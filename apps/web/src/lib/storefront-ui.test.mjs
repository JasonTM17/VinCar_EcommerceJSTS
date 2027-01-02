import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const ui = await import("./storefront-ui.ts");
const { serializeVehicle } = await import("../../../api/src/catalog/serialize-vehicle.ts");
const { formatVND } = await import("./formatters.ts");
const { getCarImage, getVehicleCardImage, getHeroBannerImage, getDisplayColorName, BRAND_MARK_IMAGE } = await import("./car-assets.ts");
const { SHOWCASE_CARD_IMAGES, getShowcaseColorImage } = await import("./showcase-images.ts");

test("hero campaigns stay in branch order and point at the cover srcset", () => {
  assert.deepEqual(ui.HERO_CAMPAIGN_IDS, ["offer", "sedan-s3", "prestige", "trail-x7", "warranty"]);
  for (const campaign of ui.HERO_CAMPAIGNS) {
    assert.match(campaign.image, new RegExp(`/assets/cars/covers/cover-${campaign.id}-1920w\\.webp$`));
    assert.match(campaign.srcSet, new RegExp(`/assets/cars/covers/cover-${campaign.id}-1920w\\.webp 1920w`));
    assert.match(campaign.srcSet, /2560w/);
    assert.match(campaign.srcSet, /3840w/);
  }
});

test("nav destinations keep the five storefront labels in order", () => {
  const labels = ui.NAV_DESTINATIONS.map((item) => item.label).join(" | ");
  let cursor = 0;
  for (const label of ui.NAV_LABELS) {
    const at = labels.indexOf(label, cursor);
    assert.notEqual(at, -1, label);
    cursor = at + label.length;
  }
  assert.equal(ui.NAV_DESTINATIONS.length, 5);
});

test("dismiss clears the open menu, dialog, narrow nav, and scroll lock", () => {
  const open = ui.openDialog("compare");
  assert.equal(open.dialogId, "compare");
  assert.equal(open.scrollLocked, true);
  const narrow = ui.toggleNarrow(ui.closedOverlay());
  assert.equal(narrow.narrowOpen, true);
  assert.equal(narrow.menuId, null);
  const withMenu = ui.openMenu(narrow, "san-pham");
  assert.equal(withMenu.narrowOpen, false, "mega panel replaces the narrow list");
  assert.equal(withMenu.menuId, "san-pham");
  assert.equal(withMenu.scrollLocked, true);
  const backToNarrow = ui.toggleNarrow(ui.openMenu(ui.closedOverlay(), "dich-vu"));
  assert.equal(backToNarrow.menuId, null, "narrow menu closes any open mega panel");
  assert.equal(backToNarrow.narrowOpen, true);

  const closed = ui.dismissOverlays();
  assert.equal(closed.menuId, null);
  assert.equal(closed.dialogId, null);
  assert.equal(closed.narrowOpen, false);
  assert.equal(closed.scrollLocked, false);

  const body = { style: { overflow: "hidden" }, dataset: { scrollLock: "true" } };
  ui.applyScrollLock(false, body);
  assert.equal(body.style.overflow, "");
  assert.equal(body.dataset.scrollLock, undefined);
});

test("reduced motion skips the showcase count-up", () => {
  assert.equal(ui.countUpValue(0, 12, true), 12);
  const stepped = ui.countUpValue(0, 12, false);
  assert.ok(stepped > 0 && stepped < 12);
});

test("a mapped card price equals the serializer output for the same published model", () => {
  const serialized = serializeVehicle({
    id: "m-sedan",
    name: "LV-Sedan S3",
    slug: "lv-sedan-s3",
    status: "PUBLISHED",
    category: "Sedan",
    seats: 5,
    powertrain: "Electric",
    segment: "pho-thong",
    bodyStyle: "Sedan 5 chỗ",
    cardImage: "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp",
    heroImage: "/assets/cars/covers/cover-sedan-s3-1920w.webp",
    gallery: [{ src: "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp", label: "Studio" }],
    specGroups: [{ title: "Phiên bản", rows: [{ label: "Standard", value: "430 km" }] }],
    listing: { popular: true, fresh: true, offer: false },
    brand: { name: "Lạc Việt EV", slug: "lac-viet-ev" },
    trims: [
      {
        id: "t-plus",
        name: "Plus",
        basePriceVnd: 536000000n,
        rangeKm: 495,
        batteryKwh: { toString: () => "72.00" },
        colors: [{ name: "Đen", hex: "#111827", surchargeVnd: 0n }],
        options: [{ name: "Sạc", priceVnd: 9500000n }],
      },
      {
        id: "t-std",
        name: "Standard",
        basePriceVnd: 479000000n,
        rangeKm: 430,
        batteryKwh: { toString: () => "60.00" },
        colors: [{ name: "Ngọc", hex: "#F8FAFC", surchargeVnd: 0n }],
        options: [],
      },
    ],
  });

  assert.equal(serialized.trims[0].basePriceVnd, "536000000");
  assert.equal(serialized.trims[1].basePriceVnd, "479000000");
  assert.equal(serialized.brand.slug, undefined);
  const card = ui.toShowcaseCard(serialized);
  assert.ok(card);
  assert.equal(card.priceVnd, "479000000");
  assert.equal(card.priceLabel, formatVND(serialized.trims[1].basePriceVnd));
  assert.match(card.priceLabel, /479\.000\.000/);
  assert.match(card.priceLabel, /₫/);
  assert.equal(ui.toShowcaseCard({ ...serialized, status: "DRAFT" }), null);
});

test("showcase filters keep search, body, seats, and a max price, and drop anything outside", () => {
  const sedan = {
    slug: "lv-sedan-s3",
    name: "LV-Sedan S3",
    segment: "pho-thong",
    bodyStyle: "Sedan",
    image: "",
    priceVnd: "479000000",
    priceLabel: "479",
    rangeKm: 430,
    seats: 5,
    powerHp: 170,
    popular: true,
    fresh: false,
    offer: false,
    colors: [],
  };
  const suv = { ...sedan, slug: "lv-5-suv", name: "LV-5 SUV", bodyStyle: "SUV", priceVnd: "800000000", seats: 7, popular: false };
  const kept = ui.filterShowcase([sedan, suv], { query: "sedan", bodyStyle: "Sedan", seats: 5, maxPriceVnd: "500000000" });
  assert.deepEqual(kept.map((card) => card.slug), ["lv-sedan-s3"]);
  assert.deepEqual(ui.filterShowcase([sedan, suv], { maxPriceVnd: "900000000" }).map((card) => card.slug), ["lv-sedan-s3", "lv-5-suv"]);
  assert.deepEqual(ui.filterShowcase([suv], { query: "không có" }), []);
});

test("compare keeps three cars and marks the lower price and longer range", () => {
  const cheap = {
    slug: "a",
    name: "A",
    segment: "pho-thong",
    bodyStyle: "Sedan",
    image: "",
    priceVnd: "400000000",
    priceLabel: formatVND("400000000"),
    rangeKm: 300,
    seats: 5,
    powerHp: 100,
    popular: false,
    fresh: false,
    offer: false,
    colors: [],
  };
  const dear = { ...cheap, slug: "b", name: "B", priceVnd: "700000000", priceLabel: formatVND("700000000"), rangeKm: 500, powerHp: null };
  assert.deepEqual(ui.toggleComparePick(["a"], "b"), ["a", "b"]);
  assert.deepEqual(ui.toggleComparePick(["a", "b", "c"], "d"), ["a", "b", "c"]);
  assert.deepEqual(ui.toggleComparePick(["a", "b"], "a"), ["b"]);
  const facts = ui.compareFacts([cheap, dear]);
  const price = facts.find((row) => row.id === "price");
  const range = facts.find((row) => row.id === "range");
  const power = facts.find((row) => row.id === "power");
  assert.equal(price.leadIndex, 0);
  assert.equal(price.values[0], cheap.priceLabel);
  assert.equal(range.leadIndex, 1);
  assert.equal(power.values[1], "—");
  assert.equal(power.leadIndex, null);
});

test("the installment label is the simulate payment", () => {
  const simulation = {
    principalVnd: "479000000",
    annualRateBps: 750,
    termMonths: 36,
    method: "EQUAL_PAYMENT",
    monthlyPaymentVnd: "14900231",
  };
  assert.equal(ui.installmentLabel(simulation), formatVND(simulation.monthlyPaymentVnd));
  assert.equal(ui.installmentLabel({ monthlyPaymentVnd: "14900231.5" }), null);
});

test("a chat failure still resolves to the deterministic consult reply", () => {
  assert.equal(ui.consultReply(null, true), ui.AI_FALLBACK_REPLY);
  assert.equal(ui.consultReply({ message: { content: "" } }, false), ui.AI_FALLBACK_REPLY);
  assert.equal(ui.consultReply({ message: { content: "Pin được bảo hành 10 năm." } }, false), "Pin được bảo hành 10 năm.");
});

test("unknown vehicle imagery falls back to the neutral brand mark, never another model", () => {
  assert.equal(getCarImage("not-a-catalog-model"), BRAND_MARK_IMAGE);
});

test("every seeded catalog slug resolves to its own existing local card image", () => {
  const expected = {
    "lv-trail-x7": "/assets/cars/covers/cover-trail-x7-1920w.webp",
    "lv-7-prestige": "/assets/cars/catalog-32/lv-7-prestige-indigo.webp",
    "lv-pickup-p6": "/assets/cars/catalog-32/lv-pickup-p6-titanium.webp",
    "lv-sedan-s3": "/assets/cars/catalog-32/lv-sedan-s3-black.webp",
    "lv-city-h3": "/assets/cars/catalog-32/lv-city-h3-yellow.webp",
    "lv-cargo-v9": "/assets/cars/color-illustrations/lv-cargo-v9-industrial-gray.webp",
    "lv-7-mpv": "/assets/cars/catalog-32/lv-7-mpv-ocean.webp",
    "lv-sedan-s8": "/assets/cars/covers/cover-family.webp",
    "lv-sport-gt": "/assets/cars/catalog-32/lv-sport-gt-cobalt.webp",
    "lv-5-suv": "/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp",
    "lv-urban-c5": "/assets/cars/catalog-32/lv-urban-c5-slate.webp",
    "lv-mini-m4": "/assets/cars/editorial/lv-mini-m4-cutout-sage.webp",
  };
  for (const [slug, image] of Object.entries(expected)) {
    assert.equal(getCarImage(slug), image, slug);
    assert.notEqual(image, BRAND_MARK_IMAGE, slug);
    assert.ok(existsSync(new URL(`../../public${image}`, import.meta.url)), `${slug}: missing ${image}`);
  }
});

test("vehicle cards use curated color-forward art for seeded slugs and API imagery for unknown slugs", () => {
  const source = readFileSync(new URL("../components/vehicles/VehicleCard.tsx", import.meta.url), "utf8");
  assert.match(source, /const cardImage = getVehicleCardImage\(vehicle\)/);
  assert.match(source, /src=\{cardImage\}/);
  assert.match(source, /srcSet=\{cardSrcSet\}/);
  const apiImage = "/assets/cars/catalog-32/lv-pickup-p6-silver.webp";
  // Seeded slugs keep their curated color-forward card even when an older DB cardImage is white.
  assert.equal(
    getVehicleCardImage({ slug: "lv-pickup-p6", cardImage: "/assets/cars/catalog-32/lv-pickup-p6-black.webp" }),
    SHOWCASE_CARD_IMAGES["lv-pickup-p6"],
  );
  // Unknown/admin-defined slugs still honor API catalog imagery and gallery fallbacks.
  assert.equal(getVehicleCardImage({ slug: "custom-model", cardImage: apiImage }), apiImage);
  assert.equal(
    getVehicleCardImage({
      slug: "custom-model",
      cardImage: "  ",
      gallery: [{ src: " /assets/cars/catalog-32/lv-pickup-p6-black.webp " }],
      heroImage: apiImage,
    }),
    "/assets/cars/catalog-32/lv-pickup-p6-black.webp",
  );
  assert.equal(getVehicleCardImage({ slug: "lv-pickup-p6" }), getCarImage("lv-pickup-p6"));
  assert.equal(getVehicleCardImage({ slug: "not-a-catalog-model" }), BRAND_MARK_IMAGE);
});

test("homepage showcase uses distinct color-forward defaults and interactive local color imagery", () => {
  const vehicle = {
    slug: "lv-mini-m4",
    name: "LV-Mini M4",
    status: "PUBLISHED",
    cardImage: "/assets/cars/catalog-32/lv-mini-m4-pearl.webp",
    heroImage: "/assets/cars/studio-4k/lv-mini-m4-pearl.webp",
    gallery: [{ src: "/assets/cars/catalog-32/lv-mini-m4-pearl.webp", label: "Gallery" }],
    trims: [
      {
        name: "Standard",
        basePriceVnd: "100000000",
        rangeKm: 400,
        colors: [
          { name: "Xanh Lá Zen (Zen Green)", hex: "#4ADE80", surchargeVnd: "0" },
          { name: "Trắng Brahminy (Brahminy White)", hex: "#F8FAFC", surchargeVnd: "0" },
          { name: "Hồng Iris (Iris Pink)", hex: "#F472B6", surchargeVnd: "0" },
        ],
      },
    ],
  };
  const card = ui.toShowcaseCard(vehicle);
  assert.equal(card.image, "/assets/cars/editorial/lv-mini-m4-cutout-sage.webp");
  assert.equal(card.colors[0].imageUrl, "/assets/cars/editorial/lv-mini-m4-cutout-sage.webp");
  assert.equal(card.colors[1].imageUrl, "/assets/cars/editorial/lv-mini-m4-cutout-white.webp");
  assert.equal(card.colors[2].imageUrl, "/assets/cars/color-illustrations/lv-mini-m4-iris-pink.webp");

  // Unknown slugs still prefer API catalog imagery.
  const custom = { ...vehicle, slug: "custom-showcase", cardImage: "/api/catalog-card.webp" };
  assert.equal(ui.toShowcaseCard(custom).image, "/api/catalog-card.webp");

  // Every seeded default exists locally, is unique and avoids the old white pearl default.
  const defaults = Object.values(SHOWCASE_CARD_IMAGES);
  assert.equal(defaults.length, 12);
  assert.equal(new Set(defaults).size, 12);
  for (const [slug, image] of Object.entries(SHOWCASE_CARD_IMAGES)) {
    assert.ok(existsSync(new URL(`../../public${image}`, import.meta.url)), `${slug}: missing ${image}`);
    assert.ok(!image.includes("-pearl.webp"), `${slug}: still white pearl default`);
    assert.equal(getCarImage(slug), image, slug);
  }
  // Color resolver prefers API-provided imagery, then local same-model fallback.
  assert.equal(
    getShowcaseColorImage("lv-5-suv", {
      name: "Đỏ Crimson Red",
      imageUrl: "/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp",
    }),
    "/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp",
  );
  assert.equal(
    getShowcaseColorImage("lv-urban-c5", { name: "Đỏ Crimson Red", imageUrl: null }),
    "/assets/cars/catalog-32/lv-urban-c5-red.webp",
  );
  assert.equal(
    getShowcaseColorImage("lv-urban-c5", { name: "Xanh Lạc Việt Blue", imageUrl: null }),
    "/assets/cars/color-illustrations/lv-urban-c5-blue.webp",
  );
  assert.equal(
    getShowcaseColorImage("lv-mini-m4", { name: "Hồng Iris (Iris Pink)", imageUrl: null }),
    "/assets/cars/color-illustrations/lv-mini-m4-iris-pink.webp",
  );
  assert.equal(
    getShowcaseColorImage("lv-mini-m4", { name: "Vàng Solar (Solar Yellow)", imageUrl: null }),
    "/assets/cars/color-illustrations/lv-mini-m4-solar-yellow.webp",
  );
  assert.equal(getShowcaseColorImage("lv-mini-m4", { name: "Màu không tồn tại", imageUrl: null }), null);

  // Every seeded showroom color name resolves to an existing local same-model image.
  const seededChecks = [
    ["lv-mini-m4", ["Vàng Solar (Solar Yellow)", "Trắng Brahminy (Brahminy White)", "Hồng Iris (Iris Pink)", "Xanh Lá Zen (Zen Green)"]],
    ["lv-urban-c5", ["Trắng Brahminy", "Xanh Lạc Việt Blue", "Bạc Desat Silver", "Đỏ Crimson Red"]],
    ["lv-5-suv", ["Xanh Rêu (Deep Ocean)", "Trắng Brahminy", "Đen Jet Black", "Xám Neptune Grey", "Đỏ Crimson Red"]],
    ["lv-sport-gt", ["Xanh Lạc Việt Blue", "Trắng Brahminy", "Đen Jet Black", "Xám Titan", "Đỏ Crimson Red"]],
    ["lv-7-mpv", ["Đen Jet Black", "Trắng Brahminy", "Xám Neptune Grey", "Xanh Lạc Việt Blue", "Đỏ Crimson Red"]],
    ["lv-cargo-v9", ["Xám Công nghiệp", "Trắng Tiêu chuẩn"]],
    ["lv-7-prestige", ["Xanh Indigo Flagship", "Bạc Platinum Satin", "Đen Obsidian Executive", "Ngọc trai"]],
    ["lv-sedan-s3", ["Đen Obsidian", "Ngọc trai"]],
    ["lv-city-h3", ["Vàng Năng Động", "Xanh Cobalt Thành Thị", "Trắng Ngọc Sứ"]],
    ["lv-pickup-p6", ["Xám Titanium Matte", "Bạc Alpine Satin", "Đen Stealth Graphite"]],
    ["lv-sedan-s8", ["Trắng Brahminy", "Đen Jet Black", "Bạc Desat Silver", "Đỏ Crimson Red", "Xám Neptune Grey", "Xanh Lạc Việt Blue"]],
    ["lv-trail-x7", ["Trắng Olive Expedition", "Xanh Rêu Quân Đội", "Vàng Cát Sa Mạc", "Đen Obsidian Matte"]],
  ];
  for (const [slug, names] of seededChecks) {
    const resolved = names.map((name) => getShowcaseColorImage(slug, { name, imageUrl: null }));
    assert.equal(new Set(resolved).size, names.length, `${slug}: expected unique image per color, got ${resolved}`);
    for (const img of resolved) {
      assert.ok(img && existsSync(new URL(`../../public${img}`, import.meta.url)), `${slug}: missing ${img}`);
    }
  }

  const source = readFileSync(new URL("../components/storefront/CatalogShowcase.tsx", import.meta.url), "utf8");
  assert.match(source, /Chọn màu/);
  assert.match(source, /aria-pressed=\{isActive\}/);
});

test("detail hero and turntable use catalog image urls instead of the flagship fallback", () => {
  const vehicle = {
    slug: "lv-sedan-s3",
    heroImage: "/assets/cars/covers/cover-sedan-s3-1920w.webp",
    cardImage: "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp",
    seats: 5,
    trims: [
      {
        name: "Standard",
        basePriceVnd: "479000000",
        rangeKm: 430,
        powerHp: 174,
        accelLabel: "7,8 giây",
        colors: [
          {
            name: "Ngọc trai",
            hex: "#F8FAFC",
            surchargeVnd: "0",
            imageUrl: "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp",
          },
        ],
      },
    ],
  };
  const color = vehicle.trims[0].colors[0];
  assert.equal(ui.detailHeroImage(vehicle), vehicle.heroImage);
  assert.notEqual(ui.detailHeroImage(vehicle), getHeroBannerImage(vehicle.slug));
  assert.equal(ui.detailTurntableImage(vehicle, color), color.imageUrl);
  assert.notEqual(ui.detailTurntableImage(vehicle, color), getCarImage(vehicle.slug));
  assert.equal(ui.detailTurntableImage(vehicle, { imageUrl: "  " }), vehicle.cardImage);
  assert.equal(ui.detailHeroImage({ slug: vehicle.slug, heroImage: " ", cardImage: "" }), getHeroBannerImage(vehicle.slug));
  assert.equal(
    ui.detailTurntableMode({ posterImage: vehicle.cardImage, hasSpin: false, hasReal: false }),
    "studio",
  );
  assert.equal(ui.detailTurntableMode({ posterImage: vehicle.cardImage, hasSpin: true, hasReal: false }), "3d");

  const readout = ui.detailReadout({ seats: vehicle.seats, trim: vehicle.trims[0], editorial: null });
  assert.equal(readout.accelLabel, vehicle.trims[0].accelLabel);
  assert.match(readout.powerLabel, new RegExp(String(vehicle.trims[0].powerHp)));
  assert.equal(readout.seats, vehicle.seats);
  assert.equal(readout.payloadKg, null);
  assert.notEqual(readout.accelLabel, "4,8 giây");
  assert.notEqual(readout.powerLabel, "Thuần điện");
  const powerNote = ui.detailPowerNote({ powerLabel: readout.powerLabel, powertrain: "Electric" });
  assert.equal(powerNote, readout.powerLabel);
  assert.equal(ui.detailPowerNote({ powerLabel: null, powertrain: "Electric" }), "Electric");
  assert.equal(ui.detailPowerNote({ powerLabel: null, powertrain: "  " }), null);
  assert.doesNotMatch(powerNote ?? "", /Thuần điện/);
  const story = ui.detailStoryPower(readout.powerLabel);
  assert.match(story.body, new RegExp(String(vehicle.trims[0].powerHp)));
  assert.match(story.caption, new RegExp(String(vehicle.trims[0].powerHp)));
  assert.doesNotMatch(story.body, /349/);
  assert.doesNotMatch(story.caption, /349/);
  const blankStory = ui.detailStoryPower(null);
  assert.equal(blankStory.caption, "ĐỘNG CƠ ĐIỆN");
  assert.doesNotMatch(blankStory.body, /HP/);
  const stats = ui.detailHeroStats({
    powerLabel: readout.powerLabel,
    accelLabel: readout.accelLabel,
    rangeKm: vehicle.trims[0].rangeKm,
    seats: vehicle.seats,
  });
  assert.ok(stats.some((stat) => stat.value === readout.powerLabel));
  assert.equal(stats.some((stat) => stat.value.includes("349")), false);
  const withoutPower = ui.detailHeroStats({
    powerLabel: null,
    accelLabel: readout.accelLabel,
    rangeKm: vehicle.trims[0].rangeKm,
    seats: vehicle.seats,
  });
  assert.equal(withoutPower.some((stat) => stat.label === "Công suất"), false);

  const editorial = { accelerationSec: "5,8 s", powerHp: 201, payloadKg: 450 };
  const kept = ui.detailReadout({ seats: vehicle.seats, trim: vehicle.trims[0], editorial });
  assert.equal(kept.accelLabel, editorial.accelerationSec);
  assert.match(kept.powerLabel, /201/);
  assert.equal(kept.payloadKg, editorial.payloadKg);
  assert.equal(kept.seats, vehicle.seats);
});

test("search uses the catalog text query and a missing VR url is unavailable", () => {
  assert.equal(ui.catalogSearchPath("Sedan S3"), "/vehicles?q=Sedan+S3&limit=50");
  assert.equal(ui.vrAvailability(""), "unavailable");
  assert.equal(ui.vrAvailability(null), "unavailable");
  assert.equal(ui.vrAvailability("https://tours.example/lacviet"), "embed");
  assert.equal(ui.vrAvailability("/vr/dealer-hcm"), "embed");
  // Unsafe schemes must never become an iframe src or link href.
  assert.equal(ui.vrAvailability("javascript:alert(1)"), "unavailable");
  assert.equal(ui.vrAvailability("data:text/html,<script>1</script>"), "unavailable");
  assert.equal(ui.vrAvailability("//evil.example.com/x"), "unavailable");
  assert.equal(ui.vrAvailability("  javascript:alert(1) "), "unavailable");
  assert.equal(ui.isSafeVrUrl("http://insecure.example"), false);
  assert.equal(ui.isSafeVrUrl("https://tours.example/lacviet"), true);
  assert.equal(ui.isSafeVrUrl("/vr/dealer-hcm"), true);
  assert.equal(ui.themeFromStorage("dark"), "dark");
  assert.equal(ui.themeFromStorage("light"), "light");
  assert.equal(ui.themeFromStorage(null), "light");
});

// Q-4 (polish round 2): compare header images react to the picked color through
// colorAwareCarImage. The chain is color file → catalog card → catalog hero →
// editorial slug cutout → neutral brand mark, exactly mirroring the detail
// turntable helper it delegates to.
test("compare imagery prefers the picked color file, then catalog art, then the slug cutout", () => {
  const vehicle = {
    slug: "lv-sport-gt",
    cardImage: "/assets/cars/studio-4k/lv-sport-gt-pearl.webp",
    heroImage: "/assets/cars/hero-transparent/lv-sport-gt.webp",
  };
  const blue = {
    name: "Xanh Lạc Việt Blue",
    hex: "#003F87",
    surchargeVnd: "0",
    imageUrl: "/assets/cars/catalog-32/lv-sport-gt-blue.webp",
  };

  // The picked color's file wins over both catalog images.
  assert.equal(ui.colorAwareCarImage(vehicle, blue), blue.imageUrl);
  // Delegation parity: compare must never drift from the detail turntable chain.
  assert.equal(ui.colorAwareCarImage(vehicle, blue), ui.detailTurntableImage(vehicle, blue));
  assert.equal(ui.colorAwareCarImage(vehicle, null), ui.detailTurntableImage(vehicle, null));

  // A blank or missing color file falls through to the card, then the hero.
  assert.equal(ui.colorAwareCarImage(vehicle, { imageUrl: "  " }), vehicle.cardImage);
  assert.equal(ui.colorAwareCarImage(vehicle, { imageUrl: null }), vehicle.cardImage);
  assert.equal(ui.colorAwareCarImage(vehicle, null), vehicle.cardImage);
  assert.equal(ui.colorAwareCarImage(vehicle), vehicle.cardImage);
  const heroOnly = { slug: vehicle.slug, cardImage: null, heroImage: vehicle.heroImage };
  assert.equal(ui.colorAwareCarImage(heroOnly, { imageUrl: "" }), vehicle.heroImage);
  assert.equal(ui.colorAwareCarImage(heroOnly, null), vehicle.heroImage);

  // Without any catalog art the editorial cutout for the slug is the still,
  // and a picked color file still beats it.
  assert.equal(ui.colorAwareCarImage({ slug: "lv-sport-gt" }, null), getCarImage("lv-sport-gt"));
  assert.equal(ui.colorAwareCarImage({ slug: "lv-sport-gt" }, blue), blue.imageUrl);

  // An unknown slug with no art degrades to the neutral brand mark, never another model.
  assert.equal(ui.colorAwareCarImage({ slug: "not-a-catalog-model" }, null), BRAND_MARK_IMAGE);
});

test("compare columns SSR the slug cutout, then swap once the live catalog lands", () => {
  // compare/page.tsx calls colorAwareCarImage(liveBySlug.get(slug) ?? { slug }, color).
  // Before the client-side fetch resolves the map is empty, so the column only
  // knows the slug and the header SSRs the editorial cutout...
  const ssrFallback = ui.colorAwareCarImage({ slug: "lv-5-suv" }, null);
  assert.equal(ssrFallback, getCarImage("lv-5-suv"));

  // ...and once live data arrives, a seeded color resolves to its matching local
  // color illustration even when imageUrl is null — never stuck on the pearl card.
  const liveVehicle = {
    slug: "lv-5-suv",
    cardImage: "/assets/cars/studio-4k/lv-5-suv-pearl.webp",
    heroImage: "/assets/cars/hero-transparent/lv-5-suv.webp",
  };
  const seededColor = { name: "Xanh Rêu (Deep Ocean)", hex: "#14532D", surchargeVnd: "0", imageUrl: null };
  assert.equal(
    ui.colorAwareCarImage(liveVehicle, seededColor),
    "/assets/cars/color-illustrations/lv-5-suv-deep-ocean.webp",
  );
  // Unknown color names with no imageUrl still fall back to the catalog card.
  assert.equal(
    ui.colorAwareCarImage(liveVehicle, { name: "Màu thử nghiệm", hex: "#123456", surchargeVnd: "0", imageUrl: null }),
    liveVehicle.cardImage,
  );

  // A color that does carry a file (studio catalog seeds) wins over local rules.
  const filedColor = { ...seededColor, imageUrl: "/assets/cars/catalog-32/lv-5-suv-sapphire.webp" };
  assert.equal(ui.colorAwareCarImage(liveVehicle, filedColor), filedColor.imageUrl);
});

test("compare color names normalize the legacy seed brand for tooltips and labels", () => {
  // Q-4 acceptance: picking the blue swatch must read "Xanh Lạc Việt Blue",
  // never the legacy brand string the seed once carried.
  assert.equal(getDisplayColorName("Xanh VinFast Blue"), "Xanh Lạc Việt Blue");
  assert.equal(getDisplayColorName("xanh vinfast blue"), "xanh Lạc Việt blue");
  assert.equal(getDisplayColorName("Đỏ Crimson Red"), "Đỏ Crimson Red");
  assert.equal(getDisplayColorName(null), "Mặc định");
  assert.equal(getDisplayColorName(""), "Mặc định");
  assert.equal(getDisplayColorName(undefined), "Mặc định");
  assert.doesNotMatch(getDisplayColorName("Xanh VinFast Blue"), /vinfast/i);
});

test("colorAwareCarImage prefers the picked color image, then catalog fallbacks", () => {
  const vehicle = { slug: "lv-sport-gt", heroImage: "https://cdn.example/hero.webp", cardImage: "https://cdn.example/card.webp" };
  assert.equal(
    ui.colorAwareCarImage(vehicle, { imageUrl: "https://cdn.example/blue.webp" }),
    "https://cdn.example/blue.webp",
  );
  assert.equal(ui.colorAwareCarImage(vehicle, { imageUrl: null }), "https://cdn.example/card.webp");
  assert.equal(ui.colorAwareCarImage(vehicle, null), "https://cdn.example/card.webp");
  const noCard = { slug: "lv-sport-gt", heroImage: "https://cdn.example/hero.webp", cardImage: null };
  assert.equal(ui.colorAwareCarImage(noCard, null), "https://cdn.example/hero.webp");
  const bare = { slug: "lv-sport-gt", heroImage: null, cardImage: null };
  assert.ok(ui.colorAwareCarImage(bare, undefined).length > 0, "slug fallback always returns art");
  assert.equal(
    ui.colorAwareCarImage(vehicle, { imageUrl: "  " }),
    "https://cdn.example/card.webp",
    "blank imageUrl is ignored",
  );
});

test("alignSpecGroups unions titles and row labels in first-seen order with em-dash gaps", () => {
  const a = [
    { title: "Khung gầm", rows: [{ label: "Số chỗ", value: "5" }, { label: "Dẫn động", value: "AWD" }] },
    { title: "Phiên bản", rows: [{ label: "Plus", value: "440 km" }] },
  ];
  const b = [
    { title: "Phiên bản", rows: [{ label: "GT", value: "540 km" }] },
    { title: "Khung gầm", rows: [{ label: "Số chỗ", value: "2" }, { label: "Kiểu dáng", value: "Coupé" }] },
  ];
  const sections = ui.alignSpecGroups(a, b);
  assert.deepEqual(sections.map((s) => s.title), ["Khung gầm", "Phiên bản"]);
  const chassis = sections[0];
  assert.deepEqual(chassis.rows.map((r) => r.label), ["Số chỗ", "Dẫn động", "Kiểu dáng"]);
  assert.deepEqual(chassis.rows[0].values, ["5", "2"]);
  assert.deepEqual(chassis.rows[1].values, ["AWD", "—"]);
  assert.deepEqual(chassis.rows[2].values, ["—", "Coupé"]);
  const trims = sections[1];
  assert.deepEqual(trims.rows.map((r) => r.label), ["Plus", "GT"]);
  assert.deepEqual(trims.rows[0].values, ["440 km", "—"]);
  assert.deepEqual(trims.rows[1].values, ["—", "540 km"]);
});

test("alignSpecGroups returns no sections when both vehicles lack rows", () => {
  assert.deepEqual(ui.alignSpecGroups([], []), []);
  assert.deepEqual(ui.alignSpecGroups([{ title: "X", rows: [] }], []), []);
});

test("vehicleSpecGroups prefers API groups and normalizes empty values", () => {
  const vehicle = {
    name: "X", slug: "x", trims: [],
    specGroups: [{ title: "Pin", rows: [{ label: "Dung lượng", value: "82 kWh" }, { label: "Sạc nhanh", value: "" }] }],
  };
  const groups = ui.vehicleSpecGroups(vehicle);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "Pin");
  assert.deepEqual(groups[0].rows[1], { label: "Sạc nhanh", value: "—" });
});

test("vehicleSpecGroups falls back to trim and chassis fields when API groups are missing", () => {
  const vehicle = {
    name: "X", slug: "x", seats: 5, powertrain: "AWD", bodyStyle: "SUV",
    specGroups: null,
    trims: [{ name: "Plus", basePriceVnd: "100", rangeKm: 440, batteryKwh: "59.6", powerHp: 349, accelLabel: "5,8 s", colors: [] }],
  };
  const groups = ui.vehicleSpecGroups(vehicle);
  assert.deepEqual(groups.map((g) => g.title), ["Phiên bản", "Khung gầm"]);
  assert.deepEqual(groups[0].rows[0], { label: "Plus", value: "440 km · 59.6 kWh · 349 HP · 5,8 s" });
  assert.deepEqual(groups[1].rows.map((r) => r.label), ["Số chỗ", "Dẫn động", "Kiểu dáng"]);
});

test("alignSpecGroupsMany unions three columns in first-seen order with em-dash gaps", () => {
  const a = [{ title: "Khung gầm", rows: [{ label: "Số chỗ", value: "5" }] }];
  const b = [{ title: "Khung gầm", rows: [{ label: "Số chỗ", value: "7" }, { label: "Kiểu dáng", value: "MPV" }] }];
  const c = [{ title: "Pin", rows: [{ label: "Dung lượng", value: "82 kWh" }] }];
  const sections = ui.alignSpecGroupsMany([a, b, c]);
  assert.deepEqual(sections.map((s) => s.title), ["Khung gầm", "Pin"]);
  const chassis = sections[0];
  assert.deepEqual(chassis.rows[0].values, ["5", "7", "—"]);
  assert.deepEqual(chassis.rows[1].values, ["—", "MPV", "—"]);
  const battery = sections[1];
  assert.deepEqual(battery.rows[0].values, ["—", "—", "82 kWh"]);
});

test("alignSpecGroupsMany handles one column and keeps the two-column wrapper in parity", () => {
  const a = [{ title: "Pin", rows: [{ label: "Dung lượng", value: "60 kWh" }] }];
  const single = ui.alignSpecGroupsMany([a]);
  assert.deepEqual(single[0].rows[0].values, ["60 kWh"]);
  assert.deepEqual(ui.alignSpecGroupsMany([]), []);
  // The legacy two-column wrapper must produce the same union as the general version.
  const b = [{ title: "Pin", rows: [{ label: "Sạc nhanh", value: "24 phút" }] }];
  const legacy = ui.alignSpecGroups(a, b);
  const general = ui.alignSpecGroupsMany([a, b]);
  assert.deepEqual(
    legacy.map((section) => ({ title: section.title, rows: section.rows.map((row) => ({ label: row.label, values: [...row.values] })) })),
    general,
  );
});

test("compareHighlightRows marks the cheaper price and longer range, never a tie", () => {
  const columns = [
    { priceLowVnd: "400000000", maxRangeKm: 300, seats: 5, maxPowerHp: 100 },
    { priceLowVnd: "700000000", maxRangeKm: 500, seats: 7, maxPowerHp: 200 },
    { priceLowVnd: "700000000", maxRangeKm: 300, seats: 5, maxPowerHp: 200 },
  ];
  const rows = ui.compareHighlightRows(columns);
  const price = rows.find((row) => row.id === "price");
  assert.equal(price.leadIndex, 0);
  assert.match(price.values[0], /400\.000\.000/);
  const range = rows.find((row) => row.id === "range");
  assert.equal(range.leadIndex, 1);
  assert.equal(range.values[1], "500 km");
  const seats = rows.find((row) => row.id === "seats");
  assert.equal(seats.leadIndex, 1);
  // Power ties between columns 1 and 2 — no highlight, no subjective winner.
  const power = rows.find((row) => row.id === "power");
  assert.equal(power.leadIndex, null);
  assert.equal(power.values[2], "200 HP");
});

test("compareHighlightRows treats missing live data as uncomparable dashes", () => {
  const rows = ui.compareHighlightRows([
    null,
    { priceLowVnd: "400000000", maxRangeKm: 300, seats: 5, maxPowerHp: null },
  ]);
  for (const row of rows) {
    assert.equal(row.values[0], "—");
    // Only one column carries data — a lone value can never be a highlight.
    assert.equal(row.leadIndex, null);
  }
  const power = rows.find((row) => row.id === "power");
  assert.equal(power.values[1], "—");
  const price = rows.find((row) => row.id === "price");
  assert.equal(price.values[1], formatVND("400000000"));
  // A non-digit price payload is excluded exactly like a missing one — with
  // only one clean price left there is nothing to compare, so no highlight.
  const dirty = ui.compareHighlightRows([
    { priceLowVnd: "abc", maxRangeKm: 300, seats: 0, maxPowerHp: -3 },
    { priceLowVnd: "500000000", maxRangeKm: 450, seats: 5, maxPowerHp: 150 },
  ]);
  assert.equal(dirty.find((row) => row.id === "price").leadIndex, null);
  assert.equal(dirty.find((row) => row.id === "range").leadIndex, 1);
  assert.equal(dirty.find((row) => row.id === "power").leadIndex, null);
});

test("parseCompareModelSlugs validates against the showroom list and caps at the limit", () => {
  const allowed = ["lv-5-suv", "lv-sport-gt", "lv-mini-m4", "lv-7-mpv"];
  // Param absent → null so the caller applies its default comparison.
  assert.equal(ui.parseCompareModelSlugs(undefined, allowed), null);
  assert.equal(ui.parseCompareModelSlugs(null, allowed), null);
  // Unknown, duplicated and overflowing entries are silently dropped.
  assert.deepEqual(ui.parseCompareModelSlugs("lv-5-suv,not-a-car,lv-sport-gt", allowed), ["lv-5-suv", "lv-sport-gt"]);
  assert.deepEqual(ui.parseCompareModelSlugs("lv-5-suv,lv-5-suv", allowed), ["lv-5-suv"]);
  assert.deepEqual(
    ui.parseCompareModelSlugs("lv-5-suv,lv-sport-gt,lv-mini-m4,lv-7-mpv", allowed),
    ["lv-5-suv", "lv-sport-gt", "lv-mini-m4"],
  );
  // Present-but-empty or fully invalid yields an empty list, never a crash.
  assert.deepEqual(ui.parseCompareModelSlugs("", allowed), []);
  assert.deepEqual(ui.parseCompareModelSlugs("not-a-car", allowed), []);
  assert.deepEqual(ui.parseCompareModelSlugs(" , ,", allowed), []);
});

test("mobile dialogs contain horizontal overflow and keep their header accessible", () => {
  const dialogs = readFileSync(new URL("../components/storefront/CustomerToolDialogs.tsx", import.meta.url), "utf8");
  const editorial = readFileSync(new URL("../components/storefront/EditorialPanel.tsx", import.meta.url), "utf8");

  assert.match(dialogs, /items-end justify-center[\s\S]*sm:items-center/);
  assert.match(dialogs, /flex-col overflow-hidden rounded-t-3xl[\s\S]*sm:rounded-3xl/);
  assert.match(dialogs, /flex shrink-0 items-center justify-between gap-3 border-b/);
  assert.match(dialogs, /custom-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain/);
  assert.match(dialogs, /aria-label="Showroom lái thử" className="w-full min-w-0 max-w-full/);
  assert.match(dialogs, /aria-label="Khung giờ lái thử" disabled=\{slotsLoading\} className="w-full min-w-0 max-w-full/);

  assert.match(editorial, /grid min-w-0 gap-6 lg:grid-cols-\[minmax\(0,1\.1fr\)_minmax\(0,0\.9fr\)\]/);
  assert.match(editorial, /custom-scrollbar mt-3 flex min-w-0 max-w-full gap-2 overflow-x-auto overscroll-x-contain/);
  assert.match(editorial, /min-w-0 space-y-4 text-slate-900/);
  assert.match(editorial, /min-w-0 flex-col gap-1 py-2 min-\[420px\]:flex-row/);
  assert.match(editorial, /\[overflow-wrap:anywhere\]/);
  assert.match(editorial, /h-16 w-24 shrink-0 rounded-lg object-cover/);
});

test("the narrow header keeps brand and controls inside small mobile viewports", () => {
  const header = readFileSync(new URL("../components/common/Header.tsx", import.meta.url), "utf8");
  assert.match(header, /items-center gap-1 px-3 min-\[360px\]:gap-2 sm:gap-3 sm:px-4/);
  assert.match(header, /hidden text-sm font-bold tracking-\[0\.16em\] min-\[480px\]:inline/);
  assert.match(header, /flex min-h-11 min-w-11 shrink-0 items-center justify-center/);
  assert.match(header, /inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1/);
  assert.match(header, /<span className="hidden sm:inline">Menu<\/span>/);
});
