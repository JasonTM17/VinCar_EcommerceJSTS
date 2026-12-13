import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';
import { ShowroomsModule } from './modules/showrooms/showrooms.module';
import { TestDrivesModule } from './modules/test-drives/test-drives.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ChatModule } from './modules/chat/chat.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    VehiclesModule,
    ShowroomsModule,
    TestDrivesModule,
    OrdersModule,
    ChatModule,
  ],
})
export class AppModule {}
