import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { Plan } from '../../../generated/prisma/enums';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  private readonly stripe: Stripe;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {
    this.stripe = new Stripe(
      this.config.get<string>('STRIPE_SECRET_KEY') || 'sk_test_not_configured',
    );
  }

  private get frontendUrl(): string {
    return this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  }

  private priceIdForPlan(plan: 'PRO' | 'TEAM'): string {
    const key = plan === 'PRO' ? 'STRIPE_PRICE_ID_PRO' : 'STRIPE_PRICE_ID_TEAM';
    const priceId = this.config.get<string>(key);
    if (!priceId) {
      throw new BadRequestException(
        `Billing is not configured for the ${plan} plan yet`,
      );
    }
    return priceId;
  }

  private planForPriceId(priceId: string | undefined): Plan | null {
    if (!priceId) return null;
    if (priceId === this.config.get<string>('STRIPE_PRICE_ID_PRO'))
      return 'PRO';
    if (priceId === this.config.get<string>('STRIPE_PRICE_ID_TEAM'))
      return 'TEAM';
    return null;
  }

  async createCheckoutSession(
    teamId: string,
    plan: 'PRO' | 'TEAM',
  ): Promise<{ url: string }> {
    const team = await this.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
    });
    const customerId = await this.ensureStripeCustomer(
      teamId,
      team.stripeCustomerId,
    );

    const session = await this.stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: this.priceIdForPlan(plan), quantity: 1 }],
      success_url: `${this.frontendUrl}/billing?checkout=success`,
      cancel_url: `${this.frontendUrl}/billing?checkout=cancelled`,
      metadata: { teamId, plan },
      subscription_data: { metadata: { teamId, plan } },
    });

    if (!session.url) {
      throw new BadRequestException('Stripe did not return a checkout URL');
    }
    return { url: session.url };
  }

  async createPortalSession(teamId: string): Promise<{ url: string }> {
    const team = await this.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
    });
    if (!team.stripeCustomerId) {
      throw new BadRequestException(
        'This team has no billing account yet — upgrade a plan first',
      );
    }

    const session = await this.stripe.billingPortal.sessions.create({
      customer: team.stripeCustomerId,
      return_url: `${this.frontendUrl}/billing`,
    });

    return { url: session.url };
  }

  private async ensureStripeCustomer(
    teamId: string,
    existingCustomerId: string | null,
  ): Promise<string> {
    if (existingCustomerId) return existingCustomerId;

    const customer = await this.stripe.customers.create({
      metadata: { teamId },
    });
    await this.prisma.team.update({
      where: { id: teamId },
      data: { stripeCustomerId: customer.id },
    });
    return customer.id;
  }

  constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
    const webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!webhookSecret) {
      throw new BadRequestException('Stripe webhook secret is not configured');
    }
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret,
    );
  }

  async handleWebhookEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'checkout.session.completed':
        await this.onCheckoutCompleted(event.data.object);
        break;
      case 'invoice.paid':
        await this.onInvoicePaid(event.data.object);
        break;
      case 'invoice.payment_failed':
        await this.onInvoicePaymentFailed(event.data.object);
        break;
      case 'customer.subscription.updated':
        await this.onSubscriptionUpdated(event.data.object);
        break;
      case 'customer.subscription.deleted':
        await this.onSubscriptionDeleted(event.data.object);
        break;
      default:
        this.logger.debug(
          `Ignoring unhandled Stripe event type "${event.type}"`,
        );
    }
  }

  private async onCheckoutCompleted(
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    const teamId = session.metadata?.teamId;
    const plan = session.metadata?.plan as Plan | undefined;
    if (!teamId || !plan) {
      this.logger.warn(
        `checkout.session.completed missing teamId/plan metadata (session ${session.id})`,
      );
      return;
    }

    const stripeSubId =
      typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription?.id;

    await this.prisma.subscription.upsert({
      where: { teamId },
      create: { teamId, plan, status: 'active', stripeSubId },
      update: { plan, status: 'active', stripeSubId, pastDueSince: null },
    });
  }

  private async onInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
    const stripeSubId = this.subscriptionIdFromInvoice(invoice);
    if (!stripeSubId) return;

    const subscription = await this.prisma.subscription.findFirst({
      where: { stripeSubId },
    });
    if (!subscription) return;

    await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: { status: 'active', pastDueSince: null },
    });
  }

  private async onInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const stripeSubId = this.subscriptionIdFromInvoice(invoice);
    if (!stripeSubId) return;

    const subscription = await this.prisma.subscription.findFirst({
      where: { stripeSubId },
      include: { team: { select: { name: true } } },
    });
    if (!subscription) return;

    await this.notificationsService.notifyPaymentFailed(
      subscription.teamId,
      subscription.team.name,
    );
  }

  private async onSubscriptionUpdated(
    stripeSubscription: Stripe.Subscription,
  ): Promise<void> {
    const subscription = await this.prisma.subscription.findFirst({
      where: { stripeSubId: stripeSubscription.id },
    });
    if (!subscription) {
      this.logger.warn(
        `customer.subscription.updated for unknown subscription ${stripeSubscription.id}`,
      );
      return;
    }

    const item = stripeSubscription.items.data[0];
    const plan = this.planForPriceId(item?.price?.id) ?? subscription.plan;
    const status = stripeSubscription.status;
    const isPastDue = status === 'past_due';

    await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        plan,
        status,
        currentPeriodEnd: item
          ? new Date(item.current_period_end * 1000)
          : subscription.currentPeriodEnd,
        pastDueSince: isPastDue
          ? (subscription.pastDueSince ?? new Date())
          : null,
      },
    });
  }

  private async onSubscriptionDeleted(
    stripeSubscription: Stripe.Subscription,
  ): Promise<void> {
    const subscription = await this.prisma.subscription.findFirst({
      where: { stripeSubId: stripeSubscription.id },
    });
    if (!subscription) return;

    await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        plan: 'FREE',
        status: 'canceled',
        stripeSubId: null,
        currentPeriodEnd: null,
        pastDueSince: null,
      },
    });
  }

  private subscriptionIdFromInvoice(
    invoice: Stripe.Invoice,
  ): string | undefined {
    const parent = invoice.parent;
    const subscriptionDetails =
      parent?.type === 'subscription_details'
        ? parent.subscription_details
        : undefined;
    const sub = subscriptionDetails?.subscription;
    return typeof sub === 'string' ? sub : sub?.id;
  }
}
