import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { ApiKeyContext } from '../guards/api-key.guard';

export const CurrentApiKey = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): ApiKeyContext => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { apiKeyContext: ApiKeyContext }>();
    return request.apiKeyContext;
  },
);
