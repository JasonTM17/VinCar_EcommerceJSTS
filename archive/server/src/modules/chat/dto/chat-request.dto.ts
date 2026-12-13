import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export enum ChatRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
}

export class ChatMessageDto {
  @ApiProperty({ enum: ChatRole, example: 'user', description: 'Vai trò người gửi tin nhắn' })
  @IsEnum(ChatRole, { message: 'Vai trò tin nhắn không hợp lệ (chỉ chấp nhận user, assistant, system)' })
  role: ChatRole;

  @ApiProperty({ example: 'VinFast VF 3 đi được bao nhiêu km?', description: 'Nội dung tin nhắn' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Nội dung tin nhắn phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Nội dung tin nhắn không được để trống' })
  @Matches(/\S+/, { message: 'Nội dung tin nhắn không được chỉ chứa khoảng trắng' })
  @MaxLength(4000, { message: 'Nội dung tin nhắn không được vượt quá 4000 ký tự' })
  content: string;
}

export class ChatRequestDto {
  @ApiProperty({
    example: 'Tư vấn giúp tôi các dòng xe điện VinFast phù hợp đi lại trong đô thị',
    description: 'Nội dung câu hỏi của người dùng',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Nội dung câu hỏi phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Nội dung câu hỏi không được để trống' })
  @Matches(/\S+/, { message: 'Nội dung câu hỏi không được chỉ chứa khoảng trắng' })
  @MaxLength(2000, { message: 'Nội dung câu hỏi không được vượt quá 2000 ký tự' })
  message: string;

  @ApiPropertyOptional({
    type: [ChatMessageDto],
    description: 'Lịch sử hội thoại trước đó (tối đa 30 tin gần nhất)',
  })
  @IsOptional()
  @IsArray({ message: 'Lịch sử hội thoại phải là một mảng' })
  @ArrayMaxSize(30, { message: 'Lịch sử hội thoại không được vượt quá 30 tin nhắn' })
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  history?: ChatMessageDto[];

  @ApiPropertyOptional({
    example: 'vinfast-vf-3',
    description: 'Slug mẫu xe đang được xem (để AI tư vấn sát ngữ cảnh)',
  })
  @IsOptional()
  @IsString({ message: 'Slug mẫu xe phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Slug mẫu xe không được vượt quá 100 ký tự' })
  @Matches(/^[a-zA-Z0-9_-]*$/, {
    message: 'Slug mẫu xe chỉ được chứa chữ cái, chữ số, dấu gạch nối và gạch dưới',
  })
  vehicleSlug?: string;
}
