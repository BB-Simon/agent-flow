import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ExecutionGateway } from './execution.gateway';

@Module({
  imports: [JwtModule.register({})],
  providers: [ExecutionGateway],
  exports: [ExecutionGateway],
})
export class WebsocketModule {}
