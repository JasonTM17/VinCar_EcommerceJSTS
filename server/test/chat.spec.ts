import * as assert from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { ChatService } from '../src/modules/chat/chat.service';
import { ChatRole } from '../src/modules/chat/dto/chat-request.dto';

describe('VinFast AI Chatbot Service & Controller Tests', () => {
  let app: INestApplication;
  let baseUrl: string;
  let chatService: ChatService;

  before(async () => {
    // Đảm bảo môi trường test chạy an toàn ở chế độ mock
    process.env.CHAT_MOCK_MODE = 'true';

    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: false,
      }),
    );

    await app.listen(0);
    const address = app.getHttpServer().address();
    const port = typeof address === 'string' ? address : address?.port;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    chatService = app.get(ChatService);
  });

  after(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('1. ChatService Unit Tests', () => {
    it('should report status as mock provider when API key is unset or mock mode is enabled', () => {
      const status = chatService.getStatus();
      assert.strictEqual(status.provider, 'mock');
      assert.strictEqual(typeof status.configured, 'boolean');
      assert.ok(status.model);
    });

    it('should return accurate VF 3 structured response when querying about VF 3', async () => {
      const res = await chatService.sendMessage({
        message: 'Tư vấn giúp tôi giá xe VF 3 và quãng đường di chuyển',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('VF 3') || res.reply.includes('240.000.000'));
      assert.ok(res.reply.includes('215 km'));
      assert.ok(Array.isArray(res.suggestedQuestions));
      assert.ok(res.suggestedQuestions.length > 0);
      assert.ok(new Date(res.timestamp).getTime() > 0);
    });

    it('should return VF 7 details for sporty SUV queries', async () => {
      const res = await chatService.sendMessage({
        message: 'Tôi muốn tìm hiểu xe thể thao VF 7 động cơ AWD',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('VF 7'));
      assert.ok(res.reply.includes('349 mã lực') || res.reply.includes('AWD'));
    });

    it('should return battery policy information when asked about battery rental', async () => {
      const res = await chatService.sendMessage({
        message: 'Chính sách thuê pin và bảo hành pin chai như thế nào?',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('Thuê pin') || res.reply.includes('Pin'));
      assert.ok(res.reply.includes('70%'));
    });

    it('should return default structured welcoming response when message does not match specific keywords', async () => {
      const res = await chatService.sendMessage({
        message: 'Xin chào buổi sáng trợ lý!',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('VinFast'));
      assert.ok(res.reply.includes('VinFast EV Genius'));
      assert.ok(res.suggestedQuestions.length >= 3);
    });

    it('should return accurate EC Van details when querying about cargo electric van', async () => {
      const res = await chatService.sendMessage({
        message: 'Tư vấn xe chở hàng EC Van tải trọng bao nhiêu?',
        vehicleSlug: 'vinfast-ec-van',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('EC Van') || res.reply.includes('900 kg'));
      assert.ok(res.reply.includes('2.600 lít') || res.reply.includes('2600'));
    });

    it('should return accurate Lux EV Sedan details when querying sedan', async () => {
      const res = await chatService.sendMessage({
        message: 'Tư vấn xe sedan thuần điện Pininfarina',
        vehicleSlug: 'vinfast-lux-sedan',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('Lux EV Sedan') || res.reply.includes('Pininfarina'));
      assert.ok(res.reply.includes('520 km'));
    });

    it('should return accurate Limo 7 MPV details for 7-seat business class inquiries', async () => {
      const res = await chatService.sendMessage({
        message: 'Tư vấn xe MPV 7 chỗ thương gia',
        vehicleSlug: 'vinfast-limo-7',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('Limo 7') || res.reply.includes('7 chỗ'));
      assert.ok(res.reply.includes('450 km'));
    });

    it('should return accurate VF e34 pioneer C-SUV details', async () => {
      const res = await chatService.sendMessage({
        message: 'Thông số và trợ lý ảo ViVi của xe VF e34',
      });
      assert.strictEqual(res.source, 'mock');
      assert.ok(res.reply.includes('VF e34') || res.reply.includes('ViVi'));
    });

    it('should treat CHAT_MOCK_MODE=1 or CHAT_MOCK_MODE=yes as mock mode', () => {
      const prevKey = process.env.OPENAI_API_KEY;
      const prevMock = process.env.CHAT_MOCK_MODE;

      try {
        process.env.OPENAI_API_KEY = 'sk-real-looking-key';
        process.env.CHAT_MOCK_MODE = '1';
        assert.strictEqual(chatService.isConfigured(), false);

        process.env.CHAT_MOCK_MODE = 'yes';
        assert.strictEqual(chatService.isConfigured(), false);
      } finally {
        process.env.OPENAI_API_KEY = prevKey;
        process.env.CHAT_MOCK_MODE = prevMock;
      }
    });

    it('should handle simulated OpenAI API failure gracefully by falling back to mock response', async () => {
      // Tạm thời cấu hình key giả mạo để kiểm tra cơ chế error handling & fallback
      const prevKey = process.env.OPENAI_API_KEY;
      const prevMock = process.env.CHAT_MOCK_MODE;
      const prevUrl = process.env.OPENAI_BASE_URL;

      try {
        process.env.OPENAI_API_KEY = 'sk-invalid-test-key-for-error-handling';
        process.env.CHAT_MOCK_MODE = 'false';
        process.env.OPENAI_BASE_URL = 'http://127.0.0.1:1'; // Cố tình trỏ vào port không tồn tại để ép lỗi kết nối

        const res = await chatService.sendMessage({
          message: 'Tư vấn xe VF 3 đi trong phố',
        });

        // Kết quả không được quăng lỗi ra ngoài, mà phải fallback về mock an toàn
        assert.ok(res);
        assert.strictEqual(res.source, 'mock');
        assert.ok(res.reply.length > 0);
      } finally {
        // Khôi phục môi trường
        process.env.OPENAI_API_KEY = prevKey;
        process.env.CHAT_MOCK_MODE = prevMock;
        process.env.OPENAI_BASE_URL = prevUrl;
      }
    });
  });

  describe('2. End-to-End HTTP Endpoint Tests (POST /api/v1/chat)', () => {
    it('should reject requests with empty body (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      assert.strictEqual(res.status, 400);
      const json = await res.json();
      assert.ok(json.message);
    });

    it('should reject requests with blank message string (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '   ' }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should reject requests where message exceeds maximum length (400 Bad Request)', async () => {
      const longMessage = 'a'.repeat(2500);
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: longMessage }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should reject requests where history exceeds 30 items (400 Bad Request)', async () => {
      const oversizedHistory = Array.from({ length: 35 }, (_, i) => ({
        role: ChatRole.USER,
        content: `Câu hỏi số ${i}`,
      }));

      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Tư vấn xe VinFast',
          history: oversizedHistory,
        }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should reject requests where vehicleSlug exceeds 100 characters (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Tư vấn xe VinFast',
          vehicleSlug: 'a'.repeat(105),
        }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should reject requests where vehicleSlug contains invalid characters (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Tư vấn xe VinFast',
          vehicleSlug: '<script>alert(1)</script>',
        }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should reject requests where history item has invalid role (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Tư vấn xe',
          history: [
            {
              role: 'hacker_role',
              content: 'malicious',
            },
          ],
        }),
      });

      assert.strictEqual(res.status, 400);
    });

    it('should return 200 OK and valid contract for valid query', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Tư vấn giúp tôi các mẫu xe điện VinFast phù hợp gia đình trẻ',
        }),
      });

      assert.strictEqual(res.status, 200);
      const data = await res.json();

      assert.strictEqual(typeof data.reply, 'string');
      assert.ok(data.reply.length > 0);
      assert.ok(data.source === 'mock' || data.source === 'openai');
      assert.strictEqual(typeof data.model, 'string');
      assert.ok(Array.isArray(data.suggestedQuestions));
      assert.strictEqual(typeof data.timestamp, 'string');
    });

    it('should accept message with history and vehicleSlug context', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Mẫu xe này sạc nhanh trong bao lâu?',
          vehicleSlug: 'vinfast-vf-3',
          history: [
            {
              role: ChatRole.USER,
              content: 'Tôi muốn tìm hiểu xe VF 3',
            },
            {
              role: ChatRole.ASSISTANT,
              content: 'VinFast VF 3 là mẫu minicar đô thị tiện lợi.',
            },
          ],
        }),
      });

      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.ok(data.reply.includes('VF 3') || data.reply.includes('sạc'));
    });

    it('should successfully handle vehicleSlug for EC Van returning 900kg capacity specs', async () => {
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Thông số và thùng hàng thế nào?',
          vehicleSlug: 'vinfast-ec-van',
        }),
      });

      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.ok(data.reply.includes('EC Van') || data.reply.includes('900 kg'));
    });

    it('should return 200 OK on GET /api/v1/chat/status', async () => {
      const res = await fetch(`${baseUrl}/chat/status`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(typeof data.configured, 'boolean');
      assert.ok(data.provider);
      assert.ok(data.model);
    });
  });
});
