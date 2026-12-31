import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { stripControlCharacters } from '../chat/chat-nlu';
import { MAX_CONSULT_QUESTION_LENGTH, ORDER_ID_PATTERN } from './rag.constants';

function cleanString(value: unknown): unknown {
  return typeof value === 'string' ? stripControlCharacters(value).replace(/\s+/g, ' ').trim() : value;
}

export class ConsultQuestionDto {
  @Transform(({ value }) => cleanString(value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CONSULT_QUESTION_LENGTH)
  question!: string;

  @IsOptional()
  @IsString()
  @Matches(ORDER_ID_PATTERN, { message: 'orderId không hợp lệ.' })
  orderId?: string;
}

export class UpdateFlagDto {
  @IsBoolean()
  enabled!: boolean;
}
