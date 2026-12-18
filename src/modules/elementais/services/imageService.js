'use strict';

const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');

const catalogDb = require('../db/catalogDb');
const collectionDb = require('../db/collectionDb');

const IMAGES_BASE = path.join(__dirname, '../../../assets/images');

// ─── GERENCIADOR DE WORKERS (WORKER POOL) ───────────────────
class WorkerPool {
  constructor(workerPath, numWorkers) {
    this.idleWorkers = [];
    this.queue = [];
    for (let i = 0; i < numWorkers; i++) {
      const worker = new Worker(workerPath);
      this.idleWorkers.push(worker);
    }
  }

  runTask(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.processNext();
    });
  }

  processNext() {
    if (this.queue.length === 0 || this.idleWorkers.length === 0) return;
    const { task, resolve, reject } = this.queue.shift();
    const worker = this.idleWorkers.shift();

    const onMessage = (msg) => {
      worker.removeListener('error', onError);
      this.idleWorkers.push(worker); 
      this.processNext(); 
      if (msg.success) resolve(msg.result);
      else reject(new Error(msg.error));
    };

    const onError = (err) => {
      worker.removeListener('message', onMessage);
      this.idleWorkers.push(worker);
      this.processNext();
      reject(err);
    };

    worker.once('message', onMessage);
    worker.once('error', onError);
    worker.postMessage(task);
  }
}

const workerPool = new WorkerPool(path.join(__dirname, 'imageWorker.js'), 2);

async function buildIndividualCard(variantName, categoryCode, categoryName, sourceFilename, outputFilename = null, includeBackground = false) {
  const result = await workerPool.runTask({
    action: 'buildCard',
    payload: { variantName, categoryCode, categoryName, sourceFilename, outputFilename, includeBackground }
  });

  if (!outputFilename) return Buffer.from(result);
  return result; 
}

// ─── ORQUESTRAÇÃO DO MOSAICO ─────────────────────────────────
// ─── ORQUESTRAÇÃO DO MOSAICO ─────────────────────────────────
async function baseMosaicGenerator(userId, isMissing = false, validCategoryCodes = null, validSpriteIds = null) {
  // Agora buscamos também os IDs dominados para exibir a coroa no Card View
  const [ownedVariantIds, dominatedVariantIds, allVariants] = await Promise.all([
    collectionDb.getUserCollectionIds(userId),
    collectionDb.getUserDominatedIds(userId),
    catalogDb.getAllVariants()
  ]);

  // Detector de Layout: Se a busca for exatamente 1 Sprite e Nenhuma Categoria específica
  const isSingleSpriteMode = (validSpriteIds && validSpriteIds.length === 1 && (!validCategoryCodes || validCategoryCodes.length === 0));

  let variantsToProcess = allVariants.filter(v => {
    const hasVariant = ownedVariantIds.has(v.id_elemental_variant);
    const active = v.is_active === 1;
    const matchStatus = isMissing ? !hasVariant : true;
    
    let matchFilter = true;
    if (validCategoryCodes && validSpriteIds) {
      matchFilter = validCategoryCodes.includes(v.category_code) && validSpriteIds.includes(v.fk_id_sprite);
    } else if (validCategoryCodes) {
      matchFilter = validCategoryCodes.includes(v.category_code);
    } else if (validSpriteIds) {
      matchFilter = validSpriteIds.includes(v.fk_id_sprite);
    }
    
    v.hasVariant = hasVariant;
    v.isDominated = dominatedVariantIds.has(v.id_elemental_variant); // Adiciona status de dominação
    return active && matchStatus && matchFilter && v.image;
  });

  if (variantsToProcess.length === 0) return null;

  let bandLayouts = [];

  // ROTEADOR DE DADOS: Escolhe como empacotar os dados para o mosaicBuilder
  if (isSingleSpriteMode) {
    variantsToProcess.sort((a, b) => (a.category_order || 99) - (b.category_order || 99));
    bandLayouts = [{
      isSpriteMode: true,
      spriteName: variantsToProcess[0].sprite_name,
      items: variantsToProcess
    }];
  } else {
    const grouped = {};
    for (const v of variantsToProcess) {
      const code = (v.category_code || 'basic').toLowerCase();
      if (!grouped[code]) {
        grouped[code] = { code, name: v.category_name, order: v.category_order || 99, items: [] };
      }
      grouped[code].items.push(v);
    }

    const sortedCategoryCodes = Object.keys(grouped).sort((a, b) => grouped[a].order - grouped[b].order);
    bandLayouts = sortedCategoryCodes.map(code => {
      const band = grouped[code];
      band.items.sort((a, b) => {
        const nameA = (a.sprite_name || '').toLowerCase();
        const nameB = (b.sprite_name || '').toLowerCase();
        return nameA.localeCompare(nameB);
      });
      return band;
    });
  }

  const outputDir = path.join(IMAGES_BASE, 'temp_mosaics');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const prefix = isMissing ? 'missing' : 'collection';
  const filterSufixCat = validCategoryCodes ? `_cat${validCategoryCodes.join('_')}` : '';
  const filterSufixSpr = validSpriteIds ? `_spr${validSpriteIds.join('_')}` : '';
  const outputPath = path.join(outputDir, `${prefix}_${userId}${filterSufixCat}${filterSufixSpr}.jpg`);

  await workerPool.runTask({
    action: 'buildMosaic',
    payload: { bandLayouts, outputPath, validCategoryCodes }
  });
  
  return outputPath;
}

async function generateCollectionMosaic(userId, validCategoryCodes = null, validSpriteIds = null) {
  return await baseMosaicGenerator(userId, false, validCategoryCodes, validSpriteIds);
}

async function generateMissingMosaic(userId, validCategoryCodes = null, validSpriteIds = null) {
  return await baseMosaicGenerator(userId, true, validCategoryCodes, validSpriteIds);
}

module.exports = {
  buildIndividualCard,
  generateCollectionMosaic,
  generateMissingMosaic
};
// Assinaturas Atualizadas
async function generateCollectionMosaic(userId, validCategoryCodes = null, validSpriteIds = null) {
  return await baseMosaicGenerator(userId, false, validCategoryCodes, validSpriteIds);
}

async function generateMissingMosaic(userId, validCategoryCodes = null, validSpriteIds = null) {
  return await baseMosaicGenerator(userId, true, validCategoryCodes, validSpriteIds);
}

module.exports = {
  buildIndividualCard,
  generateCollectionMosaic,
  generateMissingMosaic
};