import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RagModule } from '../rag/rag.module';
import { PrismaService } from '../prisma/prisma.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [AuthModule, RagModule],
  controllers: [ChatController],
  providers: [ChatService, PrismaService],
})
export class ChatModule {}
