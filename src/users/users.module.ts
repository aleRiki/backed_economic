import { forwardRef, Module } from '@nestjs/common';
import { ContactosService } from './contactos.service';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { AuthModule } from '../auth/auth.module';
import { TasktModule } from 'src/taskt/taskt.module';
import { MetasModule } from 'src/metas/metas.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    forwardRef(() => AuthModule),
    forwardRef(() => TasktModule),
    forwardRef(() => MetasModule),
  ],
  controllers: [UsersController],
  providers: [UsersService, ContactosService],
  exports: [TypeOrmModule, UsersService, ContactosService],
})
export class UsersModule {}
