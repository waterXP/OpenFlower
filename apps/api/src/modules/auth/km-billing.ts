import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import { kmContext, kmMediaContext } from './km-models';

export function hasKmBillingContext(): boolean {
  return Boolean(kmContext.getStore() || kmMediaContext.getStore());
}

// Only adapters using an authorized KM connection can submit work for a KM session.
// Do not fall back to platform credentials even if the local account has credits.
export function assertPlatformToolAllowed(req: Request) {
  if ((req.user as { km?: boolean })?.km || hasKmBillingContext()) {
    throw new ForbiddenException('暂未开放');
  }
}
