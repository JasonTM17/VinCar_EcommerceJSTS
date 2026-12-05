import assert from "node:assert/strict";
import test from "node:test";

const {
  accessoryConfiguratorHref,
  chooseAccessoryModelFilter,
  countAccessories,
  filterAccessoryGroups,
  normalizeAccessoryCatalog,
} = await import("./accessories.ts");

test("an accessory CTA uses the existing canonical configurator share params", () => {
  const href = accessoryConfiguratorHref("lv-5-suv", "trim-plus-1", "opt-roof-rack");
  const [path, query] = href.split("?");
  const params = new URLSearchParams(query);

  assert.equal(path, "/configurator");
  assert.equal(params.get("model"), "lv-5-suv");
  assert.equal(params.get("trim"), "trim-plus-1");
  assert.equal(params.get("options"), "opt-roof-rack");
  assert.equal(params.has("trimId"), false, "legacy param is never written");
  assert.equal(params.has("price"), false);
  assert.deepEqual([...params.keys()], ["model", "trim", "options"]);
});

test("normalization keeps honest rows and drops malformed prices, duplicates and empty groups", () => {
  const groups = normalizeAccessoryCatalog({
    data: [
      {
        model: { slug: "lv-urban-c5", name: "LV-Urban C5" },
        trims: [
          {
            id: "trim-1",
            name: "Kèm pin",
            accessories: [
              {
                id: "opt-1",
                name: "Thảm sàn cao su nguyên khối",
                description: "Thảm cao su nguyên khối theo form sàn.",
                imageUrl: null,
                priceVnd: "2400000",
              },
              {
                id: "opt-1",
                name: "Bản ghi trùng",
                description: null,
                imageUrl: null,
                priceVnd: "2400000",
              },
              {
                id: "bad-money",
                name: "Giá không hợp lệ",
                description: null,
                imageUrl: null,
                priceVnd: "2400000.5",
              },
            ],
          },
          { id: "trim-empty", name: "Thuê pin", accessories: [] },
        ],
      },
      { model: { slug: "empty-model", name: "Empty" }, trims: [] },
      { model: { slug: "lv-urban-c5", name: "LV-Urban C5 duplicate" }, trims: [] },
    ],
  });

  assert.equal(groups.length, 1);
  assert.equal(groups[0].model.slug, "lv-urban-c5");
  assert.equal(groups[0].trims.length, 1);
  assert.deepEqual(groups[0].trims[0].accessories, [
    {
      id: "opt-1",
      name: "Thảm sàn cao su nguyên khối",
      description: "Thảm cao su nguyên khối theo form sàn.",
      imageUrl: null,
      priceVnd: "2400000",
    },
  ]);
  assert.equal(countAccessories(groups), 1);
  assert.deepEqual(normalizeAccessoryCatalog(null), []);
  assert.deepEqual(normalizeAccessoryCatalog({ data: "bad" }), []);
});

test("model filtering accepts only catalog slugs and invalid filters fall back to all", () => {
  const groups = normalizeAccessoryCatalog({
    data: [
      {
        model: { slug: "lv-mini-m4", name: "LV-Mini M4" },
        trims: [
          {
            id: "trim-mini",
            name: "Thuê pin",
            accessories: [{ id: "opt-cover", name: "Áo trùm xe", description: null, imageUrl: null, priceVnd: "1200000" }],
          },
        ],
      },
      {
        model: { slug: "lv-5-suv", name: "LV-5 SUV" },
        trims: [
          {
            id: "trim-suv",
            name: "Plus",
            accessories: [{ id: "opt-rack", name: "Giá nóc", description: null, imageUrl: null, priceVnd: "7500000" }],
          },
        ],
      },
    ],
  });

  assert.equal(chooseAccessoryModelFilter(groups, "lv-5-suv"), "lv-5-suv");
  assert.equal(chooseAccessoryModelFilter(groups, "not-seeded"), null);
  assert.deepEqual(filterAccessoryGroups(groups, "lv-5-suv").map((group) => group.model.slug), ["lv-5-suv"]);
  assert.deepEqual(filterAccessoryGroups(groups, null).map((group) => group.model.slug), ["lv-mini-m4", "lv-5-suv"]);
  assert.equal(countAccessories(groups), 2);
});
