import os

with open(r'd:\VinFast.web\car_base64.txt', 'r', encoding='utf-8') as f:
    car_b64 = f.read().strip()

html_content = f'''<!DOCTYPE html>
<html lang="vi" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>VinFast - Mãnh Lực Tiên Phong</title>
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
  <style>
    @keyframes pulseGlow {{
      0%, 100% {{ opacity: 0.7; filter: drop-shadow(0 0 15px rgba(0, 102, 204, 0.8)); }}
      50% {{ opacity: 1; filter: drop-shadow(0 0 25px rgba(0, 153, 255, 1)); }}
    }}
    .led-glow {{
      animation: pulseGlow 3s infinite ease-in-out;
    }}
    .glass-panel {{
      background: rgba(15, 23, 42, 0.75);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.1);
    }}
    .glass-nav {{
      background: rgba(11, 14, 20, 0.6);
      backdrop-filter: blur(20px);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }}
    input[type=range] {{
      accent-color: #0066cc;
    }}
    .car-container {{
      perspective: 1200px;
    }}
    .car-card {{
      transition: transform 0.15s ease-out, filter 0.5s ease;
      transform-style: preserve-3d;
    }}
    .studio-spotlight {{
      background: radial-gradient(ellipse at 50% 100%, rgba(255,255,255,0.15) 0%, rgba(0,102,204,0.1) 40%, transparent 70%);
    }}
  </style>
</head>
<body class="bg-[#07090E] text-slate-100 font-sans antialiased overflow-x-hidden selection:bg-blue-600 selection:text-white">

  <!-- TOP BANNER -->
  <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-blue-200 text-xs py-2 px-4 text-center border-b border-blue-800/40 flex items-center justify-center space-x-2">
    <span class="inline-block w-2 h-2 rounded-full bg-blue-400 animate-ping"></span>
    <span class="font-medium tracking-wide">ƯU ĐÃI ĐẶC QUYỀN THÁNG 11: Nhận ngay gói bảo dưỡng 3 năm & miễn phí sạc pin toàn quốc khi đặt cọc online.</span>
  </div>

  <!-- HEADER NAVIGATION -->
  <header class="sticky top-0 z-50 glass-nav transition-all duration-300">
    <div class="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
      <nav class="hidden md:flex items-center space-x-8 text-xs tracking-[0.2em] font-medium text-slate-300">
        <a href="#studio" class="hover:text-blue-400 transition">DÒNG XE SEDAN</a>
        <a href="#studio" class="hover:text-blue-400 transition">STUDIO 360°</a>
        <a href="#calculator" class="hover:text-blue-400 transition">DỰ TOÁN CHI PHÍ</a>
        <a href="#testdrive" class="hover:text-blue-400 transition">LÁI THỬ</a>
      </nav>

      <div class="flex flex-col items-center cursor-pointer group">
        <div class="w-8 h-8 relative flex items-center justify-center">
          <svg viewBox="0 0 100 100" class="w-8 h-8 text-blue-500 fill-current group-hover:text-blue-400 transition drop-shadow-[0_0_12px_rgba(0,102,204,0.7)]">
            <path d="M50 85 L20 20 L35 20 L50 62 L65 20 L80 20 Z" />
            <path d="M50 68 L32 28 L40 28 L50 52 L60 28 L68 28 Z" opacity="0.6" />
          </svg>
        </div>
        <span class="text-[12px] font-semibold tracking-[0.35em] text-white mt-1">VINFAST</span>
      </div>

      <div class="flex items-center space-x-5 text-sm">
        <button onclick="scrollToSection('testdrive')" class="hidden lg:flex items-center space-x-2 text-xs font-semibold tracking-wider px-5 py-2.5 rounded-full border border-blue-500/50 bg-blue-600/10 hover:bg-blue-600 hover:text-white transition text-blue-400">
          <span>ĐẶT LỊCH LÁI THỬ</span>
        </button>
        <button onclick="openDepositModal()" class="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold tracking-wider rounded-full shadow-lg shadow-blue-600/30 transition transform hover:scale-105">
          ĐẶT CỌC XE
        </button>
      </div>
    </div>
  </header>

  <!-- HERO SECTION -->
  <section class="relative h-[85vh] w-full flex items-center justify-center overflow-hidden">
    <div class="absolute inset-0 z-0 bg-[#07090E]">
      <canvas id="heroCanvas" class="w-full h-full object-cover opacity-90"></canvas>
    </div>

    <div class="absolute inset-0 bg-gradient-to-r from-black/95 via-black/60 to-transparent z-10 pointer-events-none"></div>
    <div class="absolute inset-0 bg-gradient-to-t from-[#07090E] via-transparent to-black/60 z-10 pointer-events-none"></div>

    <div class="relative z-20 max-w-7xl mx-auto px-6 w-full flex flex-col justify-center h-full">
      <div class="max-w-2xl">
        <div class="inline-flex items-center space-x-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400 text-xs tracking-[0.2em] font-semibold mb-6">
          <span class="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
          <span>PININFARINA ITALIAN DESIGN • LUXURY SEDAN</span>
        </div>

        <h1 class="text-4xl md:text-6xl lg:text-7xl font-serif font-normal leading-[1.1] tracking-tight mb-6">
          Tuyệt tác thiết kế <br>
          <span class="italic font-light text-slate-300">Đẳng cấp dẫn đầu</span>
        </h1>

        <p class="text-slate-400 text-sm md:text-base font-light leading-relaxed mb-8 max-w-xl">
          Đường nét khí động học tinh xảo từ studio Pininfarina danh tiếng của Ý, dải đèn LED cánh chim biểu tượng và khung gầm chuẩn Châu Âu.
        </p>

        <div class="grid grid-cols-3 gap-6 py-6 border-y border-white/10 mb-8 max-w-lg">
          <div>
            <div class="text-2xl md:text-3xl font-light text-white">228 <span class="text-xs text-blue-400 font-sans">HP</span></div>
            <div class="text-[12px] uppercase tracking-wider text-slate-400 mt-1">Động cơ Turbo 2.0L</div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-light text-white">8 <span class="text-xs text-blue-400 font-sans">Cấp</span></div>
            <div class="text-[12px] uppercase tracking-wider text-slate-400 mt-1">Hộp số tự động ZF</div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-light text-white">5 <span class="text-xs text-yellow-400 font-sans">★</span></div>
            <div class="text-[12px] uppercase tracking-wider text-slate-400 mt-1">An toàn ASEAN NCAP</div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-4">
          <button onclick="openDepositModal()" class="px-8 py-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold tracking-widest rounded-full shadow-xl shadow-blue-600/40 transition transform hover:-translate-y-0.5">
            ĐẶT CỌC NGAY • 15.000.000 Đ
          </button>
          <a href="#studio" class="px-8 py-4 border border-white/20 hover:border-white text-white text-xs font-semibold tracking-widest rounded-full glass-panel hover:bg-white/10 transition">
            TRẢI NGHIỆM ĐỔI MÀU XE 360°
          </a>
        </div>
      </div>
    </div>
  </section>

  <!-- INTERACTIVE REAL PHOTO 360 STUDIO SECTION -->
  <section id="studio" class="py-24 px-6 max-w-7xl mx-auto">
    <div class="text-center max-w-3xl mx-auto mb-12">
      <span class="text-blue-400 text-xs font-semibold tracking-[0.3em] uppercase">Showroom Trực Quan 360°</span>
      <h2 class="text-3xl md:text-5xl font-serif mt-3 text-white">Studio Khám Phá & Đổi Màu Sơn Thực Tế</h2>
      <p class="text-slate-400 text-sm mt-3">Hình ảnh thực tế xe VinFast Sedan. Hãy rê chuột hoặc kéo sang trái/phải để xoay góc 3D và chọn các màu sơn ngoại thất cao cấp.</p>
    </div>

    <!-- Luxury Studio Room -->
    <div class="glass-panel rounded-3xl p-6 md:p-12 relative overflow-hidden shadow-2xl border border-white/10">
      
      <!-- Studio Ceiling Spotlight Beam -->
      <div class="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-64 studio-spotlight pointer-events-none"></div>

      <!-- Ambient Glow Behind Car -->
      <div id="ambientGlow" class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[550px] h-[350px] bg-slate-500/20 blur-[130px] rounded-full pointer-events-none transition-all duration-700"></div>

      <!-- Car Showcase Stage -->
      <div class="relative z-10 w-full max-w-4xl mx-auto flex flex-col items-center">
        
        <!-- 3D Interactive Stage -->
        <div id="carStage" class="car-container w-full py-6 flex items-center justify-center cursor-grab active:cursor-grabbing select-none relative">
          
          <!-- Car Card with 3D Tilt & True Image -->
          <div id="carCard" class="car-card relative max-w-3xl w-full rounded-2xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.9)] border border-white/10 bg-[#0e121a]">
            
            <!-- Real VinFast Car Photo Uploaded by User -->
            <img id="carImg" src="data:image/jpeg;base64,{car_b64}" 
                 alt="VinFast Sedan" 
                 class="w-full h-auto object-contain transition-all duration-500 block pointer-events-none" />

            <!-- Dynamic Color Tint Overlay (Multiplies realistic paint sheen) -->
            <div id="colorOverlay" class="absolute inset-0 pointer-events-none transition-all duration-500 mix-blend-color opacity-0"></div>
            
            <!-- Metallic Gloss Shimmer Overlay -->
            <div id="glossOverlay" class="absolute inset-0 pointer-events-none transition-all duration-500 mix-blend-soft-light opacity-30 bg-gradient-to-tr from-transparent via-white/20 to-transparent"></div>

            <!-- Virtual Headlight Beam Effect -->
            <div id="headlightBeam" class="absolute top-[48%] left-0 w-64 h-32 bg-gradient-to-r from-cyan-400/30 to-transparent blur-xl pointer-events-none opacity-0 transition-opacity duration-500"></div>
          </div>
        </div>

        <!-- 3D Drag Hint & Headlight Toggle -->
        <div class="flex items-center justify-between w-full max-w-2xl px-4 text-xs text-slate-400 mt-3">
          <div class="flex items-center space-x-2">
            <span class="text-blue-400">⇄</span>
            <span>Rê chuột hoặc kéo sang trái/phải để xoay góc nhìn 3D</span>
          </div>
          <button onclick="toggleHeadlights()" id="lightBtn" class="flex items-center space-x-2 px-3 py-1.5 rounded-full border border-white/20 bg-white/5 hover:bg-white/15 transition text-slate-300">
            <span>💡 Bật dải đèn LED</span>
          </button>
        </div>

        <!-- Color Selector Buttons -->
        <div class="mt-8 flex flex-col md:flex-row items-center justify-between w-full pt-8 border-t border-white/10 gap-6">
          <div>
            <div class="text-xs uppercase tracking-widest text-slate-400 font-semibold mb-3">Màu sơn ngoại thất (Sơn tĩnh điện 4 lớp):</div>
            <div class="flex items-center space-x-4">
              <!-- 1. Black (Original photo) -->
              <button onclick="applyCarColor('black', '', 'Màu Đen Huyền Bí (Jet Black)', 'rgba(100,116,139,0.25)', 0)" 
                      class="color-btn w-10 h-10 rounded-full bg-[#111318] ring-2 ring-offset-2 ring-offset-[#0F172A] ring-white transform hover:scale-110 transition shadow-lg border border-slate-600" title="Đen Jet Black"></button>
              
              <!-- 2. VinFast Blue -->
              <button onclick="applyCarColor('blue', '#0047AB', 'Màu Xanh VinFast Blue', 'rgba(0,102,204,0.45)', 0.55)" 
                      class="color-btn w-10 h-10 rounded-full bg-[#0047AB] ring-2 ring-transparent ring-offset-2 ring-offset-[#0F172A] hover:ring-blue-400 transform hover:scale-110 transition shadow-lg" title="Xanh VinFast"></button>
              
              <!-- 3. Crimson Red -->
              <button onclick="applyCarColor('red', '#990011', 'Màu Đỏ Crimson Red', 'rgba(220,38,38,0.45)', 0.55)" 
                      class="color-btn w-10 h-10 rounded-full bg-[#990011] ring-2 ring-transparent ring-offset-2 ring-offset-[#0F172A] hover:ring-red-500 transform hover:scale-110 transition shadow-lg" title="Đỏ Crimson"></button>
              
              <!-- 4. Desat Silver -->
              <button onclick="applyCarColor('silver', '#cbd5e1', 'Màu Xám Bạc Desat Silver', 'rgba(203,213,225,0.35)', 0.35)" 
                      class="color-btn w-10 h-10 rounded-full bg-[#cbd5e1] ring-2 ring-transparent ring-offset-2 ring-offset-[#0F172A] hover:ring-white transform hover:scale-110 transition shadow-lg" title="Xám Bạc"></button>
            </div>
            <div id="currentColorLabel" class="text-xs text-blue-400 font-medium mt-3">Màu đang chọn: Màu Đen Huyền Bí (Jet Black)</div>
          </div>

          <!-- Price & CTA -->
          <div class="text-right">
            <div class="text-xs text-slate-400 uppercase tracking-widest">Giá niêm yết (Đã gồm VAT)</div>
            <div class="text-3xl font-light text-white mt-1">999.000.000 <span class="text-sm font-normal text-slate-400">VNĐ</span></div>
            <div class="text-xs text-emerald-400 mt-1">✓ Sẵn xe giao ngay tại Showroom Landmark 81</div>
          </div>
        </div>

      </div>
    </div>
  </section>

  <!-- CALCULATOR -->
  <section id="calculator" class="py-20 px-6 max-w-7xl mx-auto">
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
      <div class="lg:col-span-5">
        <span class="text-blue-400 text-xs font-semibold tracking-[0.25em] uppercase">Tài chính thông minh</span>
        <h2 class="text-3xl md:text-4xl font-serif text-white mt-2">Dự Toán Chi Phí & Trả Góp Mua Xe</h2>
        <p class="text-slate-400 text-sm mt-4 leading-relaxed">
          Sở hữu xe VinFast dễ dàng với gói hỗ trợ lãi suất cố định 7.5%/năm từ các ngân hàng đối tác chiến lược.
        </p>

        <div class="mt-8 space-y-4">
          <div class="flex items-center space-x-3 text-sm text-slate-300">
            <span class="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-xs">✓</span>
            <span>Hạn mức vay lên tới 80% giá trị xe</span>
          </div>
          <div class="flex items-center space-x-3 text-sm text-slate-300">
            <span class="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-xs">✓</span>
            <span>Thời gian vay linh hoạt từ 1 đến 8 năm</span>
          </div>
        </div>
      </div>

      <div class="lg:col-span-7 glass-panel rounded-3xl p-8 border border-white/10">
        <div class="space-y-6">
          <div>
            <div class="flex justify-between text-xs font-semibold uppercase tracking-wider mb-2">
              <span class="text-slate-300">Tỷ lệ trả trước: <span id="prepaidPercentLabel" class="text-blue-400 text-sm">30%</span></span>
              <span id="prepaidAmountLabel" class="text-white text-sm font-mono">299.700.000 VNĐ</span>
            </div>
            <input type="range" id="prepaidSlider" min="20" max="70" step="5" value="30" class="w-full h-2 bg-slate-800 rounded-lg cursor-pointer">
          </div>

          <div>
            <div class="flex justify-between text-xs font-semibold uppercase tracking-wider mb-2">
              <span class="text-slate-300">Thời gian vay: <span id="loanYearsLabel" class="text-blue-400 text-sm">5 Năm (60 Tháng)</span></span>
            </div>
            <input type="range" id="yearsSlider" min="1" max="8" step="1" value="5" class="w-full h-2 bg-slate-800 rounded-lg cursor-pointer">
          </div>

          <div class="bg-gradient-to-r from-blue-950/80 to-slate-900/80 rounded-2xl p-6 border border-blue-500/30 flex flex-col md:flex-row items-center justify-between gap-4">
            <div>
              <div class="text-xs uppercase tracking-widest text-blue-300">Ước tính trả hàng tháng (Gốc + Lãi)</div>
              <div id="monthlyPaymentLabel" class="text-3xl font-serif text-white mt-1">16.035.000 <span class="text-sm font-sans text-slate-400">VNĐ/tháng</span></div>
              <div class="text-[12px] text-slate-400 mt-1">*Lãi suất ưu đãi tính toán 7.5%/năm</div>
            </div>
            <button onclick="openDepositModal()" class="w-full md:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold tracking-wider rounded-xl transition shadow-lg shadow-blue-600/30 whitespace-nowrap">
              NHẬN BÁO GIÁ CHI TIẾT
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- TEST DRIVE SECTION -->
  <section id="testdrive" class="py-20 px-6 max-w-7xl mx-auto border-t border-white/10">
    <div class="max-w-2xl mx-auto text-center mb-10">
      <span class="text-blue-400 text-xs font-semibold tracking-[0.25em] uppercase">Trải nghiệm thực tế</span>
      <h2 class="text-3xl md:text-4xl font-serif text-white mt-2">Đăng Ký Lái Thử Xe VinFast</h2>
      <p class="text-slate-400 text-sm mt-3">Trải nghiệm trực tiếp cảm giác lái đầm chắc tại Showroom gần bạn nhất.</p>
    </div>

    <div class="glass-panel max-w-3xl mx-auto rounded-3xl p-8 md:p-10 border border-white/10">
      <form id="testDriveForm" onsubmit="handleTestDriveSubmit(event)" class="space-y-6">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label class="block text-xs uppercase tracking-wider text-slate-300 mb-2">Họ và tên *</label>
            <input type="text" required placeholder="Nguyễn Văn A" class="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500">
          </div>
          <div>
            <label class="block text-xs uppercase tracking-wider text-slate-300 mb-2">Số điện thoại *</label>
            <input type="tel" required placeholder="0901234567" class="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500">
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label class="block text-xs uppercase tracking-wider text-slate-300 mb-2">Dòng xe lái thử *</label>
            <select class="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500">
              <option value="sedan">VinFast Sedan Pininfarina (228 HP)</option>
              <option value="vf7">VinFast VF 7 (SUV C - 349 HP)</option>
              <option value="vf3">VinFast VF 3 (Mini SUV)</option>
            </select>
          </div>

          <div>
            <label class="block text-xs uppercase tracking-wider text-slate-300 mb-2">Showroom tiếp đón *</label>
            <select class="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500">
              <option value="sr1">VinFast Landmark 81 (Bình Thạnh, TP.HCM)</option>
              <option value="sr2">VinFast Thảo Điền (TP. Thủ Đức, TP.HCM)</option>
              <option value="sr3">VinFast Royal City (Thanh Xuân, Hà Nội)</option>
            </select>
          </div>
        </div>

        <button type="submit" class="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold tracking-widest rounded-xl shadow-xl shadow-blue-600/30 transition">
          XÁC NHẬN ĐĂNG KÝ LÁI THỬ (MIỄN PHÍ)
        </button>
      </form>
    </div>
  </section>

  <!-- MODAL ĐẶT CỌC XE VNPAY -->
  <div id="depositModal" class="fixed inset-0 z-50 bg-black/80 backdrop-blur-md hidden flex items-center justify-center p-4">
    <div class="glass-panel max-w-lg w-full rounded-3xl p-8 border border-white/20 relative shadow-2xl">
      <button onclick="closeDepositModal()" class="absolute top-6 right-6 text-slate-400 hover:text-white text-xl">✕</button>

      <div class="text-center mb-6">
        <div class="w-12 h-12 bg-blue-600/20 border border-blue-500/40 rounded-2xl flex items-center justify-center mx-auto text-blue-400 mb-3">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
        </div>
        <h3 class="text-2xl font-serif text-white">Đặt Cọc Xe Trực Tuyến</h3>
        <p class="text-xs text-slate-400 mt-1">Hệ thống kết nối trực tiếp cổng thanh toán bảo mật VNPAY Sandbox</p>
      </div>

      <div class="bg-slate-900/90 rounded-2xl p-4 border border-slate-800 mb-6 space-y-3 text-xs">
        <div class="flex justify-between">
          <span class="text-slate-400">Dòng xe:</span>
          <span class="font-semibold text-white">VinFast Sedan Luxury</span>
        </div>
        <div class="flex justify-between">
          <span class="text-slate-400">Màu ngoại thất:</span>
          <span id="modalColorText" class="font-semibold text-blue-400">Đen Jet Black</span>
        </div>
        <div class="flex justify-between">
          <span class="text-slate-400">Showroom nhận xe:</span>
          <span class="font-semibold text-white">VinFast Landmark 81</span>
        </div>
        <div class="flex justify-between pt-2 border-t border-slate-800 text-sm">
          <span class="font-semibold text-white">Tiền đặt cọc:</span>
          <span class="font-bold text-blue-400 font-mono">15.000.000 VNĐ</span>
        </div>
      </div>

      <div class="space-y-4">
        <div>
          <label class="block text-xs uppercase text-slate-400 mb-1">Họ tên chủ xe</label>
          <input type="text" value="Trần Thị Ngọc Quyên" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white">
        </div>
        <div>
          <label class="block text-xs uppercase text-slate-400 mb-1">Số CCCD / Định danh</label>
          <input type="text" value="079204012345" class="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white">
        </div>

        <button onclick="processVnPay()" id="payBtn" class="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold tracking-wider rounded-xl shadow-lg shadow-blue-600/30 transition flex items-center justify-center space-x-2">
          <span>THANH TOÁN QUA VNPAY GATEWAY</span>
        </button>
      </div>
    </div>
  </div>

  <script>
    // 1. Hero Canvas
    const canvas = document.getElementById('heroCanvas');
    const ctx = canvas.getContext('2d');
    let width, height;

    function resize() {{
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }}
    window.addEventListener('resize', resize);
    resize();

    const particles = [];
    for (let i = 0; i < 60; i++) {{
      particles.push({{
        x: (Math.random() - 0.5) * width,
        y: Math.random() * height * 0.5 + height * 0.5,
        speed: Math.random() * 4 + 2,
        length: Math.random() * 40 + 20,
      }});
    }}

    function animate() {{
      ctx.fillStyle = '#07090E';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(0, 102, 204, 0.25)';
      ctx.lineWidth = 1.5;
      const centerX = width / 2;
      const horizonY = height * 0.45;

      for (let i = -width; i <= width * 2; i += 120) {{
        ctx.beginPath();
        ctx.moveTo(centerX, horizonY);
        ctx.lineTo(i, height);
        ctx.stroke();
      }}

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
      ctx.lineWidth = 2;
      particles.forEach(p => {{
        p.y += p.speed;
        if (p.y > height) {{
          p.y = horizonY;
          p.x = (Math.random() - 0.5) * width * 1.5;
        }}
        ctx.beginPath();
        ctx.moveTo(centerX + p.x * ((p.y - horizonY) / (height - horizonY)), p.y);
        ctx.lineTo(centerX + p.x * ((p.y + p.length - horizonY) / (height - horizonY)), p.y + p.length);
        ctx.stroke();
      }});

      requestAnimationFrame(animate);
    }}
    animate();

    // 2. Interactive 3D Drag & Tilt for the Real Car Photo
    const carStage = document.getElementById('carStage');
    const carCard = document.getElementById('carCard');
    let isDragging = false;
    let startX = 0;
    let currentRotation = 0;

    carStage.addEventListener('mousedown', (e) => {{
      isDragging = true;
      startX = e.clientX;
    }});

    window.addEventListener('mousemove', (e) => {{
      if (!isDragging) return;
      const deltaX = e.clientX - startX;
      let newRot = currentRotation + deltaX * 0.12;
      if (newRot > 18) newRot = 18;
      if (newRot < -18) newRot = -18;
      carCard.style.transform = "perspective(1000px) rotateY(" + newRot + "deg) scale(1.02)";
    }});

    window.addEventListener('mouseup', () => {{
      if (isDragging) {{
        isDragging = false;
        setTimeout(() => {{
          carCard.style.transform = 'perspective(1000px) rotateY(0deg) scale(1)';
        }}, 100);
      }}
    }});

    carStage.addEventListener('mousemove', (e) => {{
      if (isDragging) return;
      const rect = carStage.getBoundingClientRect();
      const x = e.clientX - rect.left - rect.width / 2;
      const rotY = (x / (rect.width / 2)) * 6;
      carCard.style.transform = "perspective(1000px) rotateY(" + rotY + "deg)";
    }});

    carStage.addEventListener('mouseleave', () => {{
      if (!isDragging) {{
        carCard.style.transform = 'perspective(1000px) rotateY(0deg)';
      }}
    }});

    // 3. Real Car Color Switcher
    function applyCarColor(name, colorHex, label, glowRgba, opacityVal) {{
      const overlay = document.getElementById('colorOverlay');
      const ambientGlow = document.getElementById('ambientGlow');
      const currentColorLabel = document.getElementById('currentColorLabel');
      const modalColorText = document.getElementById('modalColorText');

      if (name === 'black') {{
        overlay.style.opacity = '0';
      }} else {{
        overlay.style.backgroundColor = colorHex;
        overlay.style.opacity = opacityVal.toString();
      }}

      ambientGlow.style.backgroundColor = glowRgba;
      currentColorLabel.innerText = 'Màu đang chọn: ' + label;
      modalColorText.innerText = label;

      document.querySelectorAll('.color-btn').forEach(btn => {{
        btn.classList.remove('ring-white');
        btn.classList.add('ring-transparent');
      }});
      event.target.classList.remove('ring-transparent');
      event.target.classList.add('ring-white');
    }}

    // 4. Headlight toggle
    let lightsOn = false;
    function toggleHeadlights() {{
      lightsOn = !lightsOn;
      const beam = document.getElementById('headlightBeam');
      const btn = document.getElementById('lightBtn');
      if (lightsOn) {{
        beam.style.opacity = '1';
        btn.innerHTML = '✨ Tắt dải đèn LED';
        btn.classList.add('bg-blue-600/30', 'border-blue-400');
      }} else {{
        beam.style.opacity = '0';
        btn.innerHTML = '💡 Bật dải đèn LED';
        btn.classList.remove('bg-blue-600/30', 'border-blue-400');
      }}
    }}

    // 5. Calculator Logic
    const prepaidSlider = document.getElementById('prepaidSlider');
    const yearsSlider = document.getElementById('yearsSlider');
    const totalCarPrice = 999000000;

    function updateCalculator() {{
      const percent = parseInt(prepaidSlider.value);
      const years = parseInt(yearsSlider.value);
      const prepaidAmount = (totalCarPrice * percent) / 100;
      const loanAmount = totalCarPrice - prepaidAmount;
      const months = years * 12;
      const annualRate = 0.075;
      const monthlyRate = annualRate / 12;

      const monthlyPayment = (loanAmount * monthlyRate * Math.pow(1 + monthlyRate, months)) / (Math.pow(1 + monthlyRate, months) - 1);

      document.getElementById('prepaidPercentLabel').innerText = percent + '%';
      document.getElementById('prepaidAmountLabel').innerText = prepaidAmount.toLocaleString('vi-VN') + ' VNĐ';
      document.getElementById('loanYearsLabel').innerText = years + ' Năm (' + months + ' Tháng)';
      document.getElementById('monthlyPaymentLabel').innerHTML = Math.round(monthlyPayment).toLocaleString('vi-VN') + ' <span class="text-sm font-sans text-slate-400">VNĐ/tháng</span>';
    }}

    prepaidSlider.addEventListener('input', updateCalculator);
    yearsSlider.addEventListener('input', updateCalculator);

    function openDepositModal() {{
      document.getElementById('depositModal').classList.remove('hidden');
    }}
    function closeDepositModal() {{
      document.getElementById('depositModal').classList.add('hidden');
    }}
    function scrollToSection(id) {{
      document.getElementById(id).scrollIntoView({{ behavior: 'smooth' }});
    }}

    function handleTestDriveSubmit(e) {{
      e.preventDefault();
      alert('🎉 Đăng ký lái thử thành công!\\nNhân viên Showroom VinFast Landmark 81 sẽ liên hệ với bạn trong vòng 15 phút.');
    }}

    function processVnPay() {{
      const btn = document.getElementById('payBtn');
      btn.innerText = 'Đang chuyển hướng sang VNPAY Sandbox...';
      btn.disabled = true;
      setTimeout(() => {{
        alert('💳 Chuyển hướng thành công sang Cổng Thanh Toán VNPay Sandbox!\\nMã đơn: VF-20261112-9832\\nSố tiền: 15.000.000 VNĐ');
        closeDepositModal();
        btn.innerText = 'THANH TOÁN QUA VNPAY GATEWAY';
        btn.disabled = false;
      }}, 1200);
    }}
  </script>
</body>
</html>
'''

with open(r'C:\Users\ASUS\.gemini\antigravity\brain\c16e5f19-74e0-4444-bfa0-be36a12fc0ba\vinfast-preview.html', 'w', encoding='utf-8') as f:
    f.write(html_content)

with open(r'd:\VinFast.web\preview.html', 'w', encoding='utf-8') as f:
    f.write(html_content)

print("Updated successfully!")
