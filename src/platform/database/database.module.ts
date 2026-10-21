import { Module } from '@nestjs/common';

/** Wiring location for the future PostgreSQL adapter. No connection is opened. */
@Module({})
export class DatabaseModule {}
