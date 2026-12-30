import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Por persona y no por IP: quien roba una sesión puede cambiar de IP, no de cuenta. */
@Injectable()
export class IntentosUnionGuard extends ThrottlerGuard {
  protected getTracker(req: { user: { id: number } }): Promise<string> {
    return Promise.resolve(`usuario-${req.user.id}`);
  }
}
