import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreatePaymentIntentDto {
  @IsUUID()
  orderId!: string;
}

export class SimulateDevPaymentDto {
  @IsString()
  paymentIntentId!: string;

  @IsIn(['succeeded', 'failed'])
  outcome!: 'succeeded' | 'failed';

  @IsOptional()
  @IsString()
  failureReason?: string;
}
