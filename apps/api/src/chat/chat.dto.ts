import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_MESSAGE_LENGTH, MAX_PAGE_CONTEXT_LENGTH, MAX_SESSION_ID_LENGTH } from './chat.constants';
import { stripControlCharacters } from './chat-nlu';

function cleanString(value: unknown): unknown {
  return typeof value === 'string' ? stripControlCharacters(value).replace(/\s+/g, ' ').trim() : value;
}

export class CreateChatMessageDto {
  @IsOptional()
  @Transform(({ value }) => cleanString(value))
  @IsString()
  @MaxLength(MAX_SESSION_ID_LENGTH)
  sessionId?: string;

  @Transform(({ value }) => cleanString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_MESSAGE_LENGTH)
  message!: string;

  @IsOptional()
  @Transform(({ value }) => cleanString(value))
  @IsString()
  @MaxLength(MAX_PAGE_CONTEXT_LENGTH)
  pageContext?: string;
}
