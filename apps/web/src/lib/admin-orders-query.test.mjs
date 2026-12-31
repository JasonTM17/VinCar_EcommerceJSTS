import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  ADMIN_ORDER_SEARCH_MAX_LENGTH,
  ADMIN_ORDER_SORTS,
  ADMIN_ORDER_STATUSES,
  adminOrderStatusCountList,
  adminOrdersDateRangeError,
  adminOrdersFilterKey,
  adminOrdersFilterSuffix,
  adminOrdersListPath,
  adminOrdersSummaryPath,
  buildAdminOrdersFilterParams,
  hasActiveAdminOrderFilters,
  normalizeAdminOrderFilters,
  normalizeAdminOrdersSummary,
} = await import("./admin-orders-query.ts");

test("normalizes filters, caps q, validates allowlists and keeps the default sort", () => {
  assert.equal(ADMIN_ORDER_SEARCH_MAX_LENGTH, 120);
  assert.deepEqual([...ADMIN_ORDER_STATUSES], [
    "PENDING_DEPOSIT",
    "DEPOSIT_PAID",
    "ALLOCATED",
    "DELIVERED",
    "CANCELLED",
  ]);
  assert.deepEqual([...ADMIN_ORDER_SORTS], [
    "createdAt_desc",
    "createdAt_asc",
    "amount_desc",
    "amount_asc",
    "deposit_desc",
    "deposit_asc",
  ]);

  assert.deepEqual(normalizeAdminOrderFilters(null), {
    q: "",
    status: "",
    dealerId: "",
    from: "",
    to: "",
    sort: "createdAt_desc",
  });
  assert.deepEqual(
    normalizeAdminOrderFilters({
      q: "  VIN123  ",
      status: "DEPOSIT_PAID",
      dealerId: " dealer-hcm ",
      from: "2026-01-01",
      to: "2026-01-31",
      sort: "amount_desc",
    }),
    {
      q: "VIN123",
      status: "DEPOSIT_PAID",
      dealerId: "dealer-hcm",
      from: "2026-01-01",
      to: "2026-01-31",
      sort: "amount_desc",
    },
  );
  const invalid = normalizeAdminOrderFilters({
    q: "x".repeat(200),
    status: "paid",
    sort: "createdAt",
  });
  assert.equal(invalid.q.length, ADMIN_ORDER_SEARCH_MAX_LENGTH);
  assert.equal(invalid.status, "");
  assert.equal(invalid.sort, "createdAt_desc");
});

test("builds one shared query string for list and summary with encoded params", () => {
  const filters = {
    q: "Nguyễn Văn A",
    status: "ALLOCATED",
    dealerId: "dealer-hcm",
    from: "2026-01-01",
    to: "2026-01-31",
    sort: "deposit_desc",
  };
  const query = buildAdminOrdersFilterParams(filters);
  const parsed = new URLSearchParams(query);
  assert.equal(parsed.get("q"), "Nguyễn Văn A");
  assert.equal(parsed.get("status"), "ALLOCATED");
  assert.equal(parsed.get("dealerId"), "dealer-hcm");
  assert.equal(parsed.get("from"), "2026-01-01");
  assert.equal(parsed.get("to"), "2026-01-31");
  assert.equal(parsed.get("sort"), "deposit_desc");
  assert.equal(query.includes("?"), false);

  assert.equal(
    adminOrdersListPath(filters),
    "/admin/orders?q=Nguy%E1%BB%85n+V%C4%83n+A&status=ALLOCATED&dealerId=dealer-hcm&from=2026-01-01&to=2026-01-31&sort=deposit_desc&skip=0&take=100",
  );
  assert.equal(
    adminOrdersSummaryPath(filters),
    "/admin/orders/summary?q=Nguy%E1%BB%85n+V%C4%83n+A&status=ALLOCATED&dealerId=dealer-hcm&from=2026-01-01&to=2026-01-31&sort=deposit_desc",
  );
  assert.equal(adminOrdersFilterSuffix(filters).startsWith("&q="), true);
  assert.equal(adminOrdersFilterSuffix({}), "");
  assert.equal(adminOrdersFilterKey({ sort: "createdAt_desc", q: "  " }), "");
});

test("list paging defaults/clamps safely and deep pages keep the filter query", () => {
  assert.equal(adminOrdersListPath(null), "/admin/orders?skip=0&take=100");
  assert.equal(
    adminOrdersListPath({ status: "DELIVERED" }, { skip: 25000, take: 500 }),
    "/admin/orders?status=DELIVERED&skip=25000&take=200",
  );
  assert.equal(
    adminOrdersListPath({}, { skip: -5, take: 0 }),
    "/admin/orders?skip=0&take=100",
  );
  assert.equal(adminOrdersSummaryPath({}), "/admin/orders/summary");
  assert.equal(adminOrdersSummaryPath({ q: "abc" }), "/admin/orders/summary?q=abc");
});

test("detects active filters and inverted date-only ranges", () => {
  assert.equal(hasActiveAdminOrderFilters({}), false);
  assert.equal(hasActiveAdminOrderFilters({ sort: "createdAt_desc" }), false);
  assert.equal(hasActiveAdminOrderFilters({ q: "abc" }), true);
  assert.equal(hasActiveAdminOrderFilters({ status: "CANCELLED" }), true);
  assert.equal(hasActiveAdminOrderFilters({ dealerId: "dealer-hcm" }), true);
  assert.equal(hasActiveAdminOrderFilters({ from: "2026-01-01" }), true);
  assert.equal(hasActiveAdminOrderFilters({ sort: "amount_desc" }), true);

  assert.equal(adminOrdersDateRangeError("", ""), null);
  assert.equal(adminOrdersDateRangeError("2026-01-01", ""), null);
  assert.equal(adminOrdersDateRangeError("2026-01-01", "2026-01-31"), null);
  assert.match(adminOrdersDateRangeError("2026-02-01", "2026-01-31") ?? "", /Khoảng ngày/);
});

test("normalizes the summary payload BigInt-safely and defensively", () => {
  for (const payload of [null, undefined, [], "bad", 42]) {
    const summary = normalizeAdminOrdersSummary(payload, 3);
    assert.deepEqual(summary, {
      total: 3,
      scoped: false,
      gmvVnd: "0",
      depositVnd: "0",
      discountVnd: "0",
      byStatus: [],
    });
  }

  const summary = normalizeAdminOrdersSummary(
    {
      total: "7",
      scoped: true,
      gmvVnd: "900000000000000000",
      depositVnd: 95_000_000,
      discountVnd: " 15000000 ",
      byStatus: [
        { status: "CANCELLED", count: 1 },
        { status: "DEPOSIT_PAID", count: 2 },
        { status: "DEPOSIT_PAID", count: 1 },
        { status: "LEGACY", count: "1" },
        { status: "", count: 5 },
        { status: "ALLOCATED", count: 0 },
      ],
    },
    99,
  );
  assert.deepEqual(summary, {
    total: 7,
    scoped: true,
    gmvVnd: "900000000000000000",
    depositVnd: "95000000",
    discountVnd: "15000000",
    byStatus: [
      { status: "DEPOSIT_PAID", count: 3 },
      { status: "CANCELLED", count: 1 },
      { status: "LEGACY", count: 1 },
    ],
  });
  assert.equal(JSON.stringify(summary).includes("900000000000000000"), true);

  const zeroFilled = adminOrderStatusCountList(summary);
  assert.deepEqual(
    zeroFilled.map((row) => [row.status, row.count]),
    [
      ["PENDING_DEPOSIT", 0],
      ["DEPOSIT_PAID", 3],
      ["ALLOCATED", 0],
      ["DELIVERED", 0],
      ["CANCELLED", 1],
    ],
  );
});

test("admin page wires debounced server-side order queries, summary cards, stale guards and load-more", () => {
  const page = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");

  assert.match(page, /import \{[\s\S]*adminOrdersListPath,[\s\S]*adminOrdersSummaryPath,[\s\S]*\} from "@\/lib\/admin-orders-query"/);
  // Server-side debounced search + filters, not client-side row filtering.
  assert.match(page, /setTimeout\(\(\) => \{\s*setDebouncedOrderSearch\(orderSearch\.trim\(\)\);\s*\}, 300\);/);
  assert.match(page, /const loadOrders = useCallback\(async \(filtersInput\?: AdminOrdersFilters\)/);
  assert.match(page, /apiFetch<Order\[\]>\(adminOrdersListPath\(filters, \{ skip: 0, take: 100 \}\), \{ token \}\)/);
  assert.match(page, /apiFetch<unknown>\(adminOrdersSummaryPath\(filters\), \{ token \}\)/);
  assert.match(page, /const orderSeqAtStart = orderQuerySeqRef\.current \+ 1;\s*orderQuerySeqRef\.current = orderSeqAtStart;/);
  assert.match(page, /if \(orderSeqAtStart === orderQuerySeqRef\.current\) \{/);
  assert.equal((page.match(/if \(seq !== orderQuerySeqRef\.current\) return;/g) ?? []).length >= 2, true);
  assert.equal(page.includes("const filteredOrders = useMemo"), false);
  assert.match(page, /const filterSuffix = adminOrdersFilterSuffix\(activeOrderFiltersRef\.current\);/);
  assert.match(page, /apiFetch<Order\[\]>\(`\/admin\/orders\?skip=\$\{offset\}&take=100\$\{filterSuffix\}`, \{ token \}\)/);
  assert.match(page, /dataSource=\{orders\}/);
  assert.match(page, /loading=\{!loaded \|\| ordersRefreshing\}/);

  // Filtered summary cards and status counts come from the summary endpoint.
  assert.match(page, /aria-label="Thống kê đơn hàng theo bộ lọc"/);
  assert.match(page, /Đơn khớp bộ lọc/);
  assert.match(page, /GMV theo bộ lọc/);
  assert.match(page, /Tiền cọc theo bộ lọc/);
  assert.match(page, /Giảm giá theo bộ lọc/);
  assert.match(page, /adminOrderStatusCountList\(orderSummary\)/);
  assert.match(page, /aria-label="Số đơn theo trạng thái theo bộ lọc"/);

  // Loading/error/retry states for the filtered list.
  assert.match(page, /setOrderListError\(apiErrorMessageVi\(e\)\);/);
  assert.match(page, /title="Không tải được danh sách đơn hàng theo bộ lọc"/);
  assert.match(page, /onClick=\{\(\) => void loadOrders\(\)\}[\s\S]*Thử lại/);

  // Extended controls while keeping the existing search/status/dealer filters.
  assert.match(page, /aria-label="Tìm kiếm đơn hàng"/);
  assert.match(page, /aria-label="Lọc đơn hàng theo trạng thái"/);
  assert.match(page, /aria-label="Lọc đơn hàng theo đại lý"/);
  assert.match(page, /aria-label="Lọc đơn hàng từ ngày"/);
  assert.match(page, /aria-label="Lọc đơn hàng đến ngày"/);
  assert.match(page, /aria-label="Sắp xếp đơn hàng"/);
  assert.match(page, /maxLength=\{ADMIN_ORDER_SEARCH_MAX_LENGTH\}/);

  // Existing detail drawer / allocate / deliver flows remain wired.
  assert.match(page, /<OrderDetailDrawer[\s\S]*open=\{Boolean\(detailOrderId\)/);
  assert.match(page, /order\.status === "DEPOSIT_PAID" && role === "ADMIN"/);
  assert.match(page, /order\.status === "ALLOCATED"/);
  assert.match(page, /orderDeliveryApiPath\(order\.id, order\.dealerId \?\? order\.dealer\?\.id\)/);
  assert.equal(/window\.(alert|confirm|prompt)\(/.test(page), false);
});
