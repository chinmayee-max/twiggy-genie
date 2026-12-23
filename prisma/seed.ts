import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dataDir = path.join(process.cwd(), "prisma", "data");
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  );
  const dishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  );

  console.log(`Seeding ${restaurants.length} restaurants...`);
  for (const r of restaurants) {
    const restaurantData = {
      name: r.name,
      city: r.city ?? "Bengaluru",
      cuisine: Array.isArray(r.cuisine) ? r.cuisine.join(", ") : (r.cuisine ?? "Indian"),
      rating: Number(r.rating ?? 4.0),
      isOpen: r.is_open ?? r.isOpen ?? true,
      distanceKm: Number(r.distance_km ?? r.distanceKm ?? 2.5),
      description: r.description ?? "",
    };

    await prisma.restaurant.upsert({
      where: { id: String(r.id) },
      update: restaurantData,
      create: { id: String(r.id), ...restaurantData },
    });
  }

  console.log(`Seeding ${dishes.length} dishes...`);
  for (const d of dishes) {
    const allergens = Array.isArray(d.allergens)
      ? d.allergens
      : typeof d.allergens === "string" && d.allergens.length > 0
      ? d.allergens.split(",").map((s: string) => s.trim())
      : [];

    const dietStr = String(d.veg_type ?? d.diet ?? d.dietary ?? d.type ?? "")
      .trim()
      .toLowerCase();

    const isVeg =
      typeof d.is_veg === "boolean"
        ? d.is_veg
        : typeof d.isVeg === "boolean"
        ? d.isVeg
        : ["veg", "vegetarian", "jain", "vegan"].includes(dietStr);

    const isJain = Boolean(
      d.jain_friendly ?? d.is_jain ?? d.isJain ?? dietStr === "jain"
    );

    const isEgg = Boolean(
      d.is_egg ?? d.isEgg ?? ["egg", "eggetarian"].includes(dietStr)
    );

    const dishData = {
      restaurantId: String(d.restaurant_id ?? d.restaurantId),
      name: d.name,
      description: d.description ?? "",
      price: Math.round(Number(d.price ?? 200)),
      category: d.category ?? "Main",
      isVeg,
      isJain,
      isEgg,
      spiceLevel: String(d.spice_level ?? d.spiceLevel ?? "medium").toLowerCase(),
      allergens: JSON.stringify(allergens.map((a: string) => a.toLowerCase())),
      prepTimeMin: Number(d.prep_minutes ?? d.prep_time ?? d.prepTimeMin ?? 20),
    };

    await prisma.dish.upsert({
      where: { id: String(d.id) },
      update: dishData,
      create: { id: String(d.id), ...dishData },
    });
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
