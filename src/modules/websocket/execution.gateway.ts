import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { ACCESS_TOKEN_COOKIE, JwtPayload } from '../auth/auth.constants';
import { PrismaService } from '../../prisma/prisma.service';
import { parseCookieHeader } from './cookie.util';

interface RunEventPayload {
  id: string;
  runId: string;
  nodeId: string;
  eventType: string;
  payload: unknown;
  timestamp: Date;
}

/**
 * Live-run gateway: clients authenticate via their existing access token
 * cookie and join a room scoped to one runId. Every RunEvent the execution
 * engine writes (node.started/token/tool_call/completed/error) is mirrored
 * here in real time under `run.event`, plus a `run.waiting_human` signal
 * when a HumanReviewNode pauses a run.
 */
@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:5173',
    credentials: true,
  },
})
export class ExecutionGateway {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  @SubscribeMessage('subscribe')
  async handleSubscribe(
    @MessageBody() data: { runId?: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!data?.runId) {
      client.emit('error', { message: 'runId is required' });
      return;
    }

    const payload = this.authenticate(client);
    if (!payload?.teamId) {
      client.emit('error', { message: 'Unauthorized' });
      return;
    }

    const run = await this.prisma.run.findUnique({
      where: { id: data.runId },
      select: { workflow: { select: { teamId: true } } },
    });
    if (!run || run.workflow.teamId !== payload.teamId) {
      client.emit('error', { message: 'Run not found' });
      return;
    }

    await client.join(roomFor(data.runId));
    client.emit('subscribed', { runId: data.runId });
  }

  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(
    @MessageBody() data: { runId?: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (data?.runId) {
      client.leave(roomFor(data.runId));
    }
  }

  emitToRun(runId: string, event: string, payload: unknown) {
    this.server.to(roomFor(runId)).emit(event, payload);
  }

  emitRunEvent(runId: string, event: RunEventPayload) {
    this.emitToRun(runId, 'run.event', event);
  }

  private authenticate(client: Socket): JwtPayload | null {
    const cookies = parseCookieHeader(client.handshake.headers.cookie);
    const token = cookies[ACCESS_TOKEN_COOKIE];
    if (!token) return null;

    try {
      return this.jwt.verify<JwtPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      return null;
    }
  }
}

function roomFor(runId: string): string {
  return `run:${runId}`;
}
