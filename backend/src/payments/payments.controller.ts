import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  CreatePaymentIntentDto,
  SimulateDevPaymentDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @UseGuards(JwtAuthGuard)
  @Post('intent')
  createIntent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePaymentIntentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentsService.createPaymentIntent(
      user.id,
      dto.orderId,
      idempotencyKey,
    );
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!req.rawBody) {
      throw new BadRequestException('Raw request body is required');
    }
    return this.paymentsService.handleStripeWebhook(req.rawBody, signature);
  }

  @UseGuards(JwtAuthGuard)
  @Post('dev/simulate')
  @HttpCode(HttpStatus.OK)
  simulateDev(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SimulateDevPaymentDto,
  ) {
    return this.paymentsService.simulateDevPayment(user.id, dto);
  }
}
