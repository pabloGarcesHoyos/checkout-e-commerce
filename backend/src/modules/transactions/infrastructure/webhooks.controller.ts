import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { HandlePaymentWebhookUseCase } from '../application/handle-payment-webhook.use-case';
import { PaymentWebhookDto } from './payment-webhook.dto';
import { httpStatusForDomainError } from '../../../shared/infrastructure/domain-error-http-mapper';

/**
 * Gateway events carry more fields than this API reads, and the signature may
 * cover any of them. The global pipe would reject or strip those fields, so the
 * body is typed as a plain object there and validated here without whitelist.
 */
const webhookBodyPipe = new ValidationPipe({
  expectedType: PaymentWebhookDto,
  transform: true,
});

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly handlePaymentWebhook: HandlePaymentWebhookUseCase,
  ) {}

  @Post('payment-gateway')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiBody({ type: PaymentWebhookDto })
  @ApiOkResponse({ description: 'Webhook acknowledged' })
  async handle(
    @Body(webhookBodyPipe) body: object,
  ): Promise<{ received: boolean }> {
    const dto = body as PaymentWebhookDto;
    const result = await this.handlePaymentWebhook.execute({
      payload: dto,
      transactionData: dto.data.transaction,
    });

    if (result.isErr) {
      const status =
        result.error.code === 'INVALID_WEBHOOK_SIGNATURE'
          ? HttpStatus.UNAUTHORIZED
          : httpStatusForDomainError(result.error);
      throw new HttpException(result.error.message, status);
    }

    return { received: true };
  }
}
