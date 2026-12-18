'use strict';

const { Markup } = require('telegraf');
const path = require('path');
const { getSpriteNameById } = require('../db/catalog/spriteDb');
const { getVariantsBySpriteAndSeasonAdmin, setVariantSeasonStatus } = require('../db/catalog/variantDb');
// Importe aqui o seu serviço de Jimp (ex: mosaicBuilder ou imageService)
const { buildAdminMosaic } = require('../utils/canvas/mosaicBuilder'); 

const LOADING_IMG_PATH = path.join(__dirname, '../../../assets/images/ui/loading.png');

// Função auxiliar para montar o teclado dinâmico
function buildKeyboard(seasonId, spriteId, variants) {
  const buttons = [];
  
  variants.forEach(v => {
    const statusIcon = v.in_season ? '🟢 Na Temp' : '🔴 No Cofre';
    // O payload leva o estado atual para inverter no próximo clique: cfg_toggle_vault:SEASON:SPRITE:VARIANT:CURRENT_STATUS
    buttons.push([
      Markup.button.callback(`📁 ${v.cat_name}`, 'ignore_action'),
      Markup.button.callback(statusIcon, `cfg_toggle_vault:${seasonId}:${spriteId}:${v.id_elemental_variant}:${v.in_season}`)
    ]);
  });

  buttons.push([Markup.button.callback('🖼️ Atualizar Imagem', `cfg_update_img:${seasonId}:${spriteId}`)]);
  buttons.push([Markup.button.callback('⬅️ Voltar para Personagens', `cfg_season_sprites:${seasonId}`)]);
  buttons.push([Markup.button.callback('❌ Fechar', 'cfg_fechar_painel')]);
  
  return Markup.inlineKeyboard(buttons);
}

module.exports = (bot) => {
  // ==========================================
  // TELA 4 (Fase A): Carrega Skeleton Screen
  // ==========================================
  bot.action(/^cfg_view_sprite:(\d+):(\d+)$/, async (ctx) => {
    try {
      const seasonId = ctx.match[1];
      const spriteId = ctx.match[2];
      await ctx.answerCbQuery();

      const spriteName = await getSpriteNameById(spriteId);
      const variants = await getVariantsBySpriteAndSeasonAdmin(spriteId, seasonId);

      const caption = `👾 *Gestor de Cofre: ${spriteName}*\n\nAltere o status das cartas. O painel será atualizado instantaneamente. Toque em "Atualizar Imagem" apenas para ver o resultado visual final.`;
      const keyboard = buildKeyboard(seasonId, spriteId, variants);

      // Apaga a mensagem de texto anterior
      await ctx.deleteMessage();

      // Envia o Skeleton Screen (Loading)
      await ctx.replyWithPhoto(
        { source: LOADING_IMG_PATH },
        { parse_mode: 'Markdown', caption: caption, ...keyboard }
      );

    } catch (error) {
      console.error('[ERRO] cfg_view_sprite:', error);
      ctx.answerCbQuery('Erro ao carregar o gestor visual.', { show_alert: true });
    }
  });

  // ==========================================
  // Otimistic UI: Altera status sem gerar imagem
  // ==========================================
  bot.action(/^cfg_toggle_vault:(\d+):(\d+):(\d+):(\d)$/, async (ctx) => {
    try {
      const seasonId = ctx.match[1];
      const spriteId = ctx.match[2];
      const variantId = ctx.match[3];
      const currentStatus = parseInt(ctx.match[4]);
      
      const newStatus = currentStatus === 1 ? 0 : 1;

      // 1. Atualiza no banco de dados imediatamente
      await setVariantSeasonStatus(seasonId, variantId, newStatus);
      
      // 2. Recarrega as variantes para remontar os botões
      const variants = await getVariantsBySpriteAndSeasonAdmin(spriteId, seasonId);
      const keyboard = buildKeyboard(seasonId, spriteId, variants);

      // 3. Atualiza APENAS os botões na tela (Alta performance)
      await ctx.editMessageReplyMarkup(keyboard.reply_markup);
      await ctx.answerCbQuery(newStatus ? 'Ativado na Temporada!' : 'Enviado para o Cofre!');

    } catch (error) {
      console.error('[ERRO] cfg_toggle_vault:', error);
      ctx.answerCbQuery('Erro ao alterar status.', { show_alert: true });
    }
  });

  // ==========================================
  // Fase C: Atualização Manual (Jimp Render)
  // ==========================================
  bot.action(/^cfg_update_img:(\d+):(\d+)$/, async (ctx) => {
    try {
      const seasonId = ctx.match[1];
      const spriteId = ctx.match[2];
      
      // Responde à query apenas UMA VEZ aqui
      await ctx.answerCbQuery('A gerar nova imagem...', { show_alert: false });

      const variants = await getVariantsBySpriteAndSeasonAdmin(spriteId, seasonId);

      // TODO: Substituir pelo seu método real do Jimp. 
      // Exemplo: const finalImageBuffer = await buildAdminMosaic(variants);
      const mockImageBuffer = { source: LOADING_IMG_PATH }; 

      try {
        await ctx.editMessageMedia({
          type: 'photo',
          media: mockImageBuffer, // Troque para finalImageBuffer depois
          caption: ctx.callbackQuery.message.caption,
          parse_mode: 'Markdown'
        }, {
          reply_markup: ctx.callbackQuery.message.reply_markup
        });
      } catch (editError) {
        // Ignora o erro se a imagem for exatamente a mesma (caso do nosso mock atual)
        if (!editError.description.includes('is not modified')) {
          throw editError;
        }
      }

    } catch (error) {
      console.error('[ERRO] cfg_update_img:', error);
      // Não usamos ctx.answerCbQuery aqui pois já foi respondido no início do bloco
    }
  });

  // Ignora o clique no botão de Categoria (Apenas visual/label)
  bot.action('ignore_action', (ctx) => ctx.answerCbQuery());
};