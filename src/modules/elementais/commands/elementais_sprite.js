'use strict';

const path = require('path');
const fs = require('fs');

const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');
const socialDb = require('../db/socialDb');
const imageService = require('../services/imageService');
const uiService = require('../services/uiService');
const { sendErrorLog } = require('../../../utils/logger'); 

const IMAGES_BASE = path.join(__dirname, '../../../assets/images/');

module.exports = (bot, helpers) => {
  const { sendEphemeralOrNormalText, deleteEphemeralOrNormal } = helpers;

  async function sendBaseSpritesMenu(ctx, isEdit) {
    const allVariants = await catalogDb.getAllVariants();
    const activeVariants = allVariants.filter(v => v.is_active === 1);
    
    const spritesMap = new Map();
    for(const v of activeVariants) {
        if(!spritesMap.has(v.fk_id_sprite)) spritesMap.set(v.fk_id_sprite, { id: v.fk_id_sprite, name: v.sprite_name });
    }
    const sprites = Array.from(spritesMap.values()).sort((a,b) => a.name.localeCompare(b.name));

    const inline_keyboard = [];
    for (let i = 0; i < sprites.length; i += 2) {
      const row = [];
      row.push({ text: `👾 ${sprites[i].name}`, callback_data: `el_sp_${sprites[i].id}` });
      if (sprites[i+1]) row.push({ text: `👾 ${sprites[i+1].name}`, callback_data: `el_sp_${sprites[i+1].id}` });
      inline_keyboard.push(row);
    }
    
    inline_keyboard.push([{ text: '🔙 Voltar aos Modos', callback_data: 'el_mode_select' }]);
    inline_keyboard.push([{ text: '🗑️ Fechar', callback_data: 'el_close' }]);

    const text = '🌟 <b>Visualização por Personagem</b>\n\nEscolha um personagem para gerir as suas cartas de forma rápida:';
    await sendEphemeralOrNormalText(ctx, text, { inline_keyboard }, isEdit);
  }

  // Função refatorada para suportar 3 Modos: 'new', 'keyboard', 'update'
  async function sendSpriteCardView(ctx, spriteId, mode = 'new') {
    const userId = ctx.from.id.toString();
    const allVariants = await catalogDb.getAllVariants();
    const variants = allVariants.filter(v => v.is_active === 1 && v.fk_id_sprite === spriteId);
    
    if(variants.length === 0) return ctx.answerCbQuery('❌ Nenhuma carta ativa.', { show_alert: true }).catch(()=>{});

    variants.sort((a, b) => (a.category_order || 99) - (b.category_order || 99));

    const ownedIds = await collectionDb.getUserCollectionIds(userId);
    const domIds = await collectionDb.getUserDominatedIds(userId);
    
    const defaultVariant = variants.find(v => v.category_name?.toLowerCase() === 'basic') || variants[0];
    const variantDetails = await catalogDb.getVariantById(defaultVariant.id_elemental_variant);
    
    const baseCaption = uiService.buildVariantCaption(variantDetails);
    const caption = `${baseCaption}\n\n<i>Faça as suas marcações e toque em <b>"Atualizar Imagem"</b> para aplicar as mudanças visuais.</i>`;

    const spriteButtons = variants.map(v => {
      const has = ownedIds.has(v.id_elemental_variant);
      const isDom = domIds.has(v.id_elemental_variant);
      return [
        { text: (v.category_name || v.category_code).toUpperCase(), callback_data: 'noop' },
        { text: has ? '✅' : '☑️', callback_data: `el_stog_${v.id_elemental_variant}_${spriteId}` },
        { text: has ? (isDom ? '👑' : '➖') : '➖', callback_data: `el_sdom_${v.id_elemental_variant}_${spriteId}` }
      ];
    });

    // O Novo Layout de Botões que você pediu
    spriteButtons.push([{ text: '🖼️ Atualizar Imagem', callback_data: `el_supd_${spriteId}` }]);
    spriteButtons.push([
      { text: '⬅️ Voltar', callback_data: 'el_mode_spr' },
      { text: '🗑️ Fechar', callback_data: 'el_close' }
    ]);

    const keyboard = { inline_keyboard: spriteButtons };

    // MODO 1: Atualiza APENAS OS BOTÕES (Instantâneo, sem gastar CPU)
    if (mode === 'keyboard') {
      return ctx.editMessageReplyMarkup(keyboard).catch(()=>{});
    }

    // MODO 2: Abre a visualização pela primeira vez
    if (mode === 'new') {
      await deleteEphemeralOrNormal(ctx);
      
      // NOVA LÓGICA DE UX: Usa a imagem de Loading Premium
      const loadingPath = path.join(IMAGES_BASE, 'ui', 'loading.png');
      let mediaPayload;
      
      if (fs.existsSync(loadingPath)) {
        mediaPayload = { source: fs.createReadStream(loadingPath) };
      } else {
        // Fallback de segurança
        mediaPayload = { source: fs.createReadStream(path.join(IMAGES_BASE, 'background', 'Base.png')) };
      }

      // Envia a tela de "Analisando..." instantaneamente
      const sentMsg = await ctx.replyWithPhoto(mediaPayload, { 
        caption: caption, 
        parse_mode: 'HTML', 
        reply_markup: keyboard 
      }).catch(e => console.error(e));
      
      // Processa a imagem pesada em background
      if (sentMsg) {
        const mosaicPath = await imageService.generateCollectionMosaic(userId, null, [spriteId]);
        if (mosaicPath && fs.existsSync(mosaicPath)) {
          // Substitui a tela de Loading pelo Mosaico final
          await ctx.telegram.editMessageMedia(
            ctx.chat.id,
            sentMsg.message_id,
            null,
            { type: 'photo', media: { source: fs.createReadStream(mosaicPath) }, caption, parse_mode: 'HTML' },
            { reply_markup: keyboard }
          ).catch(e => {});
          
          try { fs.unlinkSync(mosaicPath); } catch(e) {}
        }
      }
      return;
    }

    // MODO 3: O utilizador clicou no botão "Atualizar Imagem"
    if (mode === 'update') {
      const mosaicPath = await imageService.generateCollectionMosaic(userId, null, [spriteId]);
      
      if (mosaicPath && fs.existsSync(mosaicPath)) {
        await ctx.editMessageMedia(
          { type: 'photo', media: { source: fs.createReadStream(mosaicPath) }, caption, parse_mode: 'HTML' },
          { reply_markup: keyboard }
        ).catch(e => {});
        try { fs.unlinkSync(mosaicPath); } catch(e) {}
      } else {
        await ctx.answerCbQuery('❌ Falha ao gerar a imagem.', { show_alert: true }).catch(()=>{});
      }
    }
  }

  // ─── ROTAS DE COMANDOS ──────────────────────────────────────────────────────

  bot.action('el_mode_spr', async (ctx) => {
    try {
      ctx.answerCbQuery().catch(()=>{});
      const isPhoto = !!(ctx.callbackQuery?.message?.photo);
      if (isPhoto) {
        await deleteEphemeralOrNormal(ctx);
        await sendBaseSpritesMenu(ctx, false);
      } else {
        await sendBaseSpritesMenu(ctx, true);
      }
    } catch (e) {}
  });

  bot.action(/^el_sp_(\d+)$/, async (ctx) => {
    try {
      const spriteId = parseInt(ctx.match[1]);
      ctx.answerCbQuery().catch(()=>{}); 
      await sendSpriteCardView(ctx, spriteId, 'new');
    } catch (e) { await sendErrorLog(ctx, 'Erro ao abrir Card View', e); }
  });

  bot.action(/^el_stog_(\d+)_(\d+)$/, async (ctx) => {
    try {
      const varId = parseInt(ctx.match[1]);
      const spriteId = parseInt(ctx.match[2]);
      const userId = ctx.from.id.toString();

      await collectionDb.toggleVariantInCollection(userId, varId);
      if (socialDb && socialDb.updateUserElementalConfig) {
        socialDb.updateUserElementalConfig(userId, { collection_image_id: null }).catch(()=>{});
      }

      ctx.answerCbQuery().catch(()=>{});
      
      // Chama o MODO KEYBOARD (Altera o ✅ instantaneamente)
      await sendSpriteCardView(ctx, spriteId, 'keyboard');
    } catch (e) { await sendErrorLog(ctx, 'Erro toggle variante', e); }
  });

  bot.action(/^el_sdom_(\d+)_(\d+)$/, async (ctx) => {
    try {
      const varId = parseInt(ctx.match[1]);
      const spriteId = parseInt(ctx.match[2]);
      const userId = ctx.from.id.toString();

      await collectionDb.toggleVariantDomination(userId, varId);
      ctx.answerCbQuery().catch(()=>{});
      
      // Chama o MODO KEYBOARD (Altera o 👑 instantaneamente)
      await sendSpriteCardView(ctx, spriteId, 'keyboard'); 
    } catch (error) {
      if (error.message === 'NOT_IN_COLLECTION') {
        ctx.answerCbQuery('❌ Necessário obter a variante primeiro!', { show_alert: true }).catch(()=>{});
      } else {
        await sendErrorLog(ctx, 'Erro dominação', error);
      }
    }
  });

  // NOVO BOTÃO: Rota para Renderização Forçada da Imagem
  bot.action(/^el_supd_(\d+)$/, async (ctx) => {
    try {
      const spriteId = parseInt(ctx.match[1]);
      ctx.answerCbQuery('🎨 Desenhando imagem...', { show_alert: false }).catch(()=>{});
      
      // Chama o MODO UPDATE (Roda o Jimp e edita a media)
      await sendSpriteCardView(ctx, spriteId, 'update');
    } catch (e) { await sendErrorLog(ctx, 'Erro ao atualizar imagem', e); }
  });
};