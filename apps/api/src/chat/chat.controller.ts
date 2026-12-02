import { Body, Controller, Delete, Get, Header, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CHAT_MESSAGE_RATE_LIMIT } from './chat.constants';
import { CreateChatMessageDto } from './chat.dto';
import { ChatService } from './chat.service';

@Controller('chat')
@UseGuards(ThrottlerGuard)
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly jwt: JwtService,
  ) {}

  @Post('messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: CHAT_MESSAGE_RATE_LIMIT, ttl: 60_000 } })
  postMessage(@Body() dto: CreateChatMessageDto, @Headers('authorization') authorization?: string) {
    return this.chat.postMessage(dto, this.optionalUserId(authorization));
  }

  @Get('sessions/:id/messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listMessages(@Param('id') sessionId: string, @Headers('authorization') authorization?: string) {
    return this.chat.listMessages(sessionId, this.optionalUserId(authorization));
  }

  @Delete('sessions/:id')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  deleteSession(@Param('id') sessionId: string, @Headers('authorization') authorization?: string) {
    return this.chat.deleteSession(sessionId, this.optionalUserId(authorization));
  }

  private optionalUserId(authorization?: string): string | undefined {
    if (!authorization?.startsWith('Bearer ')) return undefined;
    try {
      const payload = this.jwt.verify<{ sub?: string }>(authorization.slice(7));
      return typeof payload.sub === 'string' ? payload.sub : undefined;
    } catch {
      return undefined;
    }
  }
}
