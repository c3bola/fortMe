'use strict';

const { query } = require('../../../database/dbConnection');

/**
 * Busca todas as capas da galeria global
 */
async function getAllCovers() {
  return await query('SELECT * FROM tb_elemental_cover ORDER BY is_default DESC, id_cover ASC');
}

/**
 * Adiciona uma nova capa à galeria global (Uso Administrativo)
 */
async function addGlobalCover(fileId, name) {
  const result = await query(
    'INSERT INTO tb_elemental_cover (file_id, name, is_default) VALUES (?, ?, 0)',
    [fileId, name]
  );
  return result.insertId;
}

/**
 * Define uma capa como padrão global do sistema
 */
async function setGlobalDefaultCover(coverId) {
  await query('UPDATE tb_elemental_cover SET is_default = 0');
  await query('UPDATE tb_elemental_cover SET is_default = 1 WHERE id_cover = ?', [coverId]);
}

/**
 * Registra a capa personalizada escolhida pelo usuário
 */
async function setUserCustomCover(userId, fileId) {
  // Garante que o registro de configuração do usuário exista
  const existing = await query('SELECT * FROM tb_elemental_user_config WHERE fk_id_user = ?', [userId]);
  if (existing.length === 0) {
    await query('INSERT INTO tb_elemental_user_config (fk_id_user) VALUES (?)', [userId]);
  }
  
  await query(
    'UPDATE tb_elemental_user_config SET custom_cover_file_id = ?, updated_at = NOW() WHERE fk_id_user = ?',
    [fileId, userId]
  );
}

/**
 * Verifica se um usuário possui assinatura ativa no Clubinho
 */
async function hasActiveSubscription(userId) {
  const result = await query(
    `SELECT id_subscription FROM tb_subscription 
     WHERE fk_id_user = ? AND status = 'ACTIVE' 
     AND (end_date IS NULL OR end_date >= CURDATE()) LIMIT 1`,
    [userId]
  );
  return result.length > 0;
}

module.exports = {
  getAllCovers,
  addGlobalCover,
  setGlobalDefaultCover,
  setUserCustomCover,
  hasActiveSubscription
};