import { ApiProperty } from '@nestjs/swagger';

export class ChatResponseDto {
  @ApiProperty({
    example: 'VinFast VF 3 là dòng minicar điện thời thượng, giá chỉ từ 240.000.000 VNĐ...',
    description: 'Nội dung phản hồi tư vấn từ AI',
  })
  reply: string;

  @ApiProperty({
    example: 'openai',
    enum: ['openai', 'mock'],
    description: 'Nguồn sinh câu trả lời: OpenAI API hoặc bộ mô phỏng chuyên gia nội bộ',
  })
  source: 'openai' | 'mock';

  @ApiProperty({
    example: 'gpt-4o-mini',
    description: 'Tên mô hình AI được áp dụng',
  })
  model: string;

  @ApiProperty({
    example: ['VF 3 có những màu sắc nào?', 'Chính sách thuê pin VF 3 như thế nào?'],
    description: 'Các câu hỏi gợi ý tiếp theo dành cho người dùng',
  })
  suggestedQuestions: string[];

  @ApiProperty({
    example: '2026-11-16T09:30:00.000Z',
    description: 'Thời điểm phản hồi (ISO 8601)',
  })
  timestamp: string;
}

export class ChatStatusDto {
  @ApiProperty({ example: true, description: 'Trạng thái cấu hình OpenAI API Key' })
  configured: boolean;

  @ApiProperty({ example: 'openai', enum: ['openai', 'mock'] })
  provider: 'openai' | 'mock';

  @ApiProperty({ example: 'gpt-4o-mini' })
  model: string;
}
