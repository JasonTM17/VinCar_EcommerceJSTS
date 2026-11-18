import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto/chat-request.dto';
import { ChatResponseDto, ChatStatusDto } from './dto/chat-response.dto';

@ApiTags('Chat & AI Consulting')
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Gửi tin nhắn tư vấn xe điện VinFast tới AI Consultant (OpenAI ChatGPT / Fallback Engine)',
    description:
      'Nhận câu hỏi từ người dùng và trả về nội dung tư vấn chi tiết về xe điện VinFast, pin, trạm sạc và chính sách ưu đãi.',
  })
  @ApiResponse({
    status: 200,
    description: 'Phản hồi tư vấn thành công từ AI',
    type: ChatResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Dữ liệu đầu vào không hợp lệ (ví dụ tin nhắn rỗng hoặc quá dài)',
  })
  async sendMessage(@Body() dto: ChatRequestDto): Promise<ChatResponseDto> {
    return this.chatService.sendMessage(dto);
  }

  @Get('status')
  @ApiOperation({
    summary: 'Kiểm tra trạng thái cấu hình và nhà cung cấp AI Chatbot',
    description: 'Trả về thông tin kết nối OpenAI hoặc chế độ mô phỏng nội bộ (Mock).',
  })
  @ApiResponse({
    status: 200,
    type: ChatStatusDto,
  })
  getStatus(): ChatStatusDto {
    return this.chatService.getStatus();
  }
}
