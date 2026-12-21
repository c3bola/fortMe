'use strict';

const { query } = require('../../../database/dbConnection');

async function getCategoryByCode(code) {
  const result = await query('SELECT * FROM tb_elemental_category WHERE code = ? AND is_active = 1', [code]);
  return result.length > 0 ? result[0] : null;
}

async function getSpriteBySlug(slug) {
  const result = await query('SELECT * FROM tb_elemental_sprite WHERE slug = ? AND is_active = 1', [slug]);
  return result.length > 0 ? result[0] : null;
}

async function createSprite(slug, name, description) {
  const result = await query(
    'INSERT INTO tb_elemental_sprite (slug, name, description, is_active) VALUES (?, ?, ?, 1)', 
    [slug, name, description]
  );
  return result.insertId;
}

async function createVariant(spriteId, categoryId, location, summonCost, dropChance, imagePath) {
  const result = await query(
    `INSERT INTO tb_elemental_variant 
     (fk_id_sprite, fk_id_category, location, summon_cost, drop_chance, image, is_active) 
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [spriteId, categoryId, location, summonCost, dropChance, imagePath]
  );
  return result.insertId;
}

async function getAllVariants() {
  const result = await query(
    `SELECT v.*, s.slug, s.name AS sprite_name,
            c.code AS category_code, c.name AS category_name,
            r.name AS rarity_name
     FROM tb_elemental_variant v
     JOIN tb_elemental_sprite s ON v.fk_id_sprite = s.id_elemental_sprite
     JOIN tb_elemental_category c ON v.fk_id_category = c.id_elemental_category
     LEFT JOIN tb_elemental_rarity r ON v.fk_id_rarity = r.id_elemental_rarity
     WHERE v.is_active = 1 AND s.is_active = 1 AND c.is_active = 1
     ORDER BY c.display_order ASC, s.display_order ASC`
  );
  return result;
}

async function updateVariantImage(variantId, imagePath) {
  await query('UPDATE tb_elemental_variant SET image = ? WHERE id_elemental_variant = ?', [imagePath, variantId]);
}

module.exports = {
  getCategoryByCode,
  getSpriteBySlug,
  createSprite,
  createVariant,
  getAllVariants,
  updateVariantImage
};