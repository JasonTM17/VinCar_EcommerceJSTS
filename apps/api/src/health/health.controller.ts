import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { analyzeMessage, normalizeText } from '../chat/chat-nlu';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', db: 'up', time: new Date().toISOString(), build: 'nlu-debug-v3-20251218' };
  }

  @Get('nlu-debug')
  debugNlu(@Query('msg') msg: string) {
    const text = msg || 'Xe có bảo hiểm không?';
    const normalized = normalizeText(text);
    const result = analyzeMessage(text, []);
    return {
      input: text,
      normalized,
      intent: result.intent,
      build: 'nlu-debug-v3-20251218',
    };
  }
}
