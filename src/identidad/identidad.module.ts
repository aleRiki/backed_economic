import { Global, Module } from '@nestjs/common';
import { IdentidadService } from './identidad.service';

@Global()
@Module({ providers: [IdentidadService], exports: [IdentidadService] })
export class IdentidadModule {}
