import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Account } from 'src/accounts/entities/account.entity';
import { Card } from 'src/card/entities/card.entity';
import { Presupuesto } from 'src/presupuesto/entities/presupuesto.entity';
import { AccessService } from './access.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Card, Account, Presupuesto])],
  providers: [AccessService],
  exports: [AccessService],
})
export class AccessModule {}
