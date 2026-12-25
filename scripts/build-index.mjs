#!/usr/bin/env node
/* 扫 packs/ 目录，重建 index.json
   包文件自带 meta，所以不需要额外的元数据文件。
   用法：node scripts/build-index.mjs  （在仓库根目录执行） */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const PACK_DIR = 'packs';
const OUT_FILE = 'index.json';
const KINDS = new Set([
  'theme', 'icon-pack', 'widget', 'global-style',
  'chat-theme', 'story-theme',
  'character', 'lorebook', 'preset', 'regex'
]);

const FACETS = new Set(['full', 'bubble', 'avatar', 'shell', 'list', 'chat', 'characters', 'persona']);
const STORY_PAGES = new Set(['chat', 'list', 'characters', 'persona']);
const STORY_TAG_PREFIX = 'story-page:';

/** 老包没写 meta.facets：线上美化从 payload.part 推，线下美化从 payload.page 推 */
function facetsOf(pack, meta) {
  if (pack.kind === 'story-theme') {
    const page = String((pack.payload && pack.payload.page) || '');
    if (STORY_PAGES.has(page)) return [page];
    const marked = Array.isArray(meta.facets) ? meta.facets.find((item) => STORY_PAGES.has(item)) : '';
    if (marked) return [marked];
    const prefix = Array.isArray(meta.tags) ? meta.tags.find((tag) => String(tag || '').startsWith(STORY_TAG_PREFIX)) : '';
    const fallback = prefix ? String(prefix).slice(STORY_TAG_PREFIX.length) : '';
    // 这个改动之前导出的线下包没有 page，当时只可能是剧情界面用的
    return [STORY_PAGES.has(fallback) ? fallback : 'chat'];
  }
  const raw = Array.isArray(meta.facets) ? meta.facets : null;
  if (raw) return raw.filter((item) => FACETS.has(item));
  if (pack.kind !== 'chat-theme') return [];
  const part = String((pack.payload && pack.payload.part) || '');
  if (!part || part === 'pack') return ['full'];
  return FACETS.has(part) ? [part] : [];
}

/** 单个包有问题只跳过它，不能让整次构建失败（否则一个坏文件会拦住所有上架） */
function warn(message) {
  console.error('[build-index] ' + message);
}

function fail(message) {
  console.error('[build-index] ' + message);
  process.exitCode = 1;
}

async function main() {
  let files = [];
  try {
    files = await readdir(PACK_DIR);
  } catch (err) {
    fail('找不到 ' + PACK_DIR + ' 目录');
    return;
  }

  const items = [];
  const names = files.filter((name) => name.endsWith('.json')).sort();

  for (const name of names) {
    const full = join(PACK_DIR, name);
    const text = await readFile(full, 'utf8');

    let pack;
    try {
      pack = JSON.parse(text);
    } catch (err) {
      warn(name + ' 不是合法 JSON，已跳过');
      continue;
    }

    const meta = pack && pack.meta;
    if (!meta || !meta.name || !KINDS.has(pack.kind)) {
      warn(name + ' 缺少 meta.name 或 kind 不合法（kind=' + (pack && pack.kind) + '），已跳过');
      continue;
    }

    items.push({
      id: name.replace(/\.json$/i, ''),
      kind: pack.kind,
      name: meta.name,
      author: meta.author || '',
      desc: meta.desc || '',
      tags: (Array.isArray(meta.tags) ? meta.tags : []).filter((tag) => !String(tag || '').startsWith(STORY_TAG_PREFIX)),
      facets: facetsOf(pack, meta),
      packVersion: meta.packVersion || '1.0.0',
      url: './' + PACK_DIR + '/' + encodeURI(name),
      size: Buffer.byteLength(text, 'utf8'),
      hash: 'sha256:' + createHash('sha256').update(text, 'utf8').digest('hex')
    });
  }

  const index = {
    format: 'aiphone-market-index',
    version: 1,
    name: '公共集市',
    items
  };

  await writeFile(OUT_FILE, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log('[build-index] 已写入 ' + OUT_FILE + '，共 ' + items.length + ' 个包');
}

main().catch((err) => fail(err && err.message));
