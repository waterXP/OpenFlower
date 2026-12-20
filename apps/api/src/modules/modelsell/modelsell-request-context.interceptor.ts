import { kmContext } from '../auth/km-models';
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { ModelsellExecutionContext } from './modelsell-context';

@Injectable()
export class ModelsellRequestContextInterceptor implements NestInterceptor {
  constructor(private readonly modelsellContext: ModelsellExecutionContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    return new Observable((subscriber) =>
      kmContext.run(request.kmScope, () => this.modelsellContext.run(request.modelsellCredential || null, () => next.handle().subscribe(subscriber))),
    );
  }
}
