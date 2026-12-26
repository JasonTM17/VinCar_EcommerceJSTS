import { Body, Controller, Delete, Get, Header, Headers, Param, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';
import { CHAT_MESSAGE_RATE_LIMIT } from './chat.constants';
import { CreateChatMessageDto } from './chat.dto';
import { ChatService } from './chat.service';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: CHAT_MESSAGE_RATE_LIMIT, ttl: 60_000 } })
  async postMessage(@Body() dto: CreateChatMessageDto, @Headers('authorization') authorization?: string) {
    return this.chat.postMessage(dto, await this.optionalUserId(authorization));
  }

  @Get('sessions/:id/messages')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async listMessages(@Param('id') sessionId: string, @Headers('authorization') authorization?: string) {
    return this.chat.listMessages(sessionId, await this.optionalUserId(authorization));
  }

  @Delete('sessions/:id')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async deleteSession(@Param('id') sessionId: string, @Headers('authorization') authorization?: string) {
    return this.chat.deleteSession(sessionId, await this.optionalUserId(authorization));
  }

  /**
   * Chat is usable anonymously, so a bad or stale token degrades to `undefined`
   * instead of a 401. It must not, however, keep identifying a caller whose token
   * was revoked: like AuthGuard, the account must still exist and its
   * `tokenVersion` must match the token's `tv` (logout and password reset bump it).
   */
  private async optionalUserId(authorization?: string): Promise<string | undefined> {
    if (!authorization?.startsWith('Bearer ')) return undefined;
    try {
      const payload = this.jwt.verify<{ sub?: string; tv?: number }>(authorization.slice(7));
      if (typeof payload.sub !== 'string' || !payload.sub || !Number.isInteger(payload.tv)) return undefined;
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { tokenVersion: true },
      });
      return user && user.tokenVersion === payload.tv ? payload.sub : undefined;
    } catch {
      return undefined;
    }
  }
}
