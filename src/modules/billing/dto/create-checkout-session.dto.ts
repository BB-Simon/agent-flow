import { IsIn } from 'class-validator';

export class CreateCheckoutSessionDto {
  @IsIn(['PRO', 'TEAM'])
  plan: 'PRO' | 'TEAM';
}
