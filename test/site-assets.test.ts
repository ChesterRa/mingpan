import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMingpanServer } from '../src/server';
import example from '../site-src/example.json';

const root = path.resolve(import.meta.dirname, '..');
const origin = 'https://mingpan.bzwai.com';
const endpoint = `${origin}/mcp`;

const pages = [
  { file: 'site/index.html', lang: 'zh-TW', canonical: origin },
  { file: 'site/zh-CN/index.html', lang: 'zh-CN', canonical: `${origin}/zh-CN` },
  { file: 'site/en/index.html', lang: 'en', canonical: `${origin}/en` },
  { file: 'site/ja/index.html', lang: 'ja', canonical: `${origin}/ja` },
];

describe('Mingpan 产品站静态资产', () => {
  it.each(pages)('$lang 页面具备正确端点、语言与 canonical', async (page) => {
    const html = await readFile(path.join(root, page.file), 'utf8');
    expect(html).toContain(`<html lang="${page.lang}">`);
    expect(html).toContain(`<link rel="canonical" href="${page.canonical}">`);
    expect(html).toContain(endpoint);
    expect(html).toContain('class="skip-link"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain('mcp.bzwai.com');
    expect(html).toContain(`href="https://bzwai.com/${page.lang}"`);
    expect(html).toContain('claude mcp add --transport http mingpan');
    expect(html).toContain('class="connect-steps"');
    expect(html).toContain('庚午');
    expect(html).toContain('<picture class="hero-scene"');
    expect(html).toContain('(max-width:767px)');
    expect(html).toContain('/assets/time-atlas-mobile.webp');
    expect(html).not.toContain('time-folio');
    expect(html).not.toMatch(/three\.js|unpkg\.com|type="importmap"|<canvas|<video/);
  });

  it('both responsive artwork files are local build assets', async () => {
    for (const file of ['time-atlas.webp', 'time-atlas-mobile.webp']) {
      const source = await readFile(path.join(root, 'site-src/assets', file));
      expect(await readFile(path.join(root, 'site/assets', file))).toEqual(source);
      expect(source.subarray(8, 12).toString()).toBe('WEBP');
    }
  });

  it.each(pages)('$lang 隐私说明页：独立网址、首页可达、与服务实际行为一致', async (page) => {
    const dir = path.dirname(page.file);
    const html = await readFile(path.join(root, dir, 'privacy/index.html'), 'utf8');
    const home = await readFile(path.join(root, page.file), 'utf8');
    const homePath = page.canonical === origin ? '/' : `${page.canonical.slice(origin.length)}/`;
    expect(html).toContain(`<html lang="${page.lang}">`);
    expect(html).toContain(`<link rel="canonical" href="${page.canonical}/privacy/">`);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html.match(/<h2>/g)).toHaveLength(7);
    expect(html).toContain('/mcp');
    expect(html).toContain('60');
    expect(html).toContain('Cloudflare Workers');
    expect(html).toContain('https://github.com/ChesterRa/mingpan/issues');
    expect(html).not.toMatch(/<script|data-copy/);
    expect(home).toContain(`href="${homePath}privacy/"`);
    // 语言菜单留在隐私页内，不把读者送回首页
    for (const other of pages) {
      const otherPath = other.canonical === origin ? '/' : `${other.canonical.slice(origin.length)}/`;
      expect(html).toContain(`href="${otherPath}privacy/" hreflang="${other.lang}"`);
    }
  });

  it('隐私页写的每分钟次数与线上限流配置相同', async () => {
    const wrangler = await readFile(path.join(root, 'wrangler.toml'), 'utf8');
    expect(wrangler).toMatch(/\[ratelimits\.simple\]\s+limit = 60\s+period = 60/);
  });

  it('sitemap 只发布四个语言入口与各自的隐私说明页', async () => {
    const sitemap = await readFile(path.join(root, 'site/sitemap.xml'), 'utf8');
    expect(sitemap.match(/<url>/g)).toHaveLength(8);
    expect(sitemap).toContain(`<loc>${origin}/privacy/</loc>`);
    expect(sitemap).toContain(`<loc>${origin}/ja/privacy/</loc>`);
    expect(sitemap).toContain(`<loc>${origin}</loc>`);
    expect(sitemap).toContain(`<loc>${origin}/zh-CN</loc>`);
    expect(sitemap).toContain(`<loc>${origin}/en</loc>`);
    expect(sitemap).toContain(`<loc>${origin}/ja</loc>`);
  });

  it('产品站脚本只复制固定官方端点且不采集输入', async () => {
    const script = await readFile(path.join(root, 'site/site.js'), 'utf8');
    expect(script).toContain(`const endpoint = "${endpoint}"`);
    expect(script).toContain('navigator.clipboard.writeText(endpoint)');
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
  });

  it('四語試問的複製文字與展示一致，核對值和立春分段來自實際工具', async () => {
    const server = createMingpanServer();
    const client = new Client({ name: 'site-prompts-test', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBeFalsy();
      return (result.content as { text: string }[])[0].text;
    };
    try {
      const taipei = await call('bazi_basic', {
        year: 1990, month: 5, day: 15, hour: 10, gender: 'male', timezone: 'Asia/Taipei',
      });
      const pillars = [...taipei.matchAll(/[年月日時]柱：(..)（/gu)].map(match => match[1]);
      expect(pillars).toEqual(['庚午', '辛巳', '庚辰', '辛巳']);
      const date = { year: 2017, month: 2, day: 3 };
      const lunar = await call('calendar_convert', { ...date, direction: 'solar2lunar' });
      expect(lunar).toContain('正月初七');
      expect(lunar).toContain('雞');
      const chart = await call('bazi_basic', date);
      const rows = [...chart.matchAll(/^- ([\d:]+).*?年柱 (..)\s+月柱 (..)\s+日柱 (..)/gmu)]
        .map(match => match.slice(1));
      expect(rows).toHaveLength(3);
      const spring = await call('jieqi_query', { year: 2027 });
      const time = spring.match(/立春\s*\|\s*([\d :-]+)/u)?.[1].trim();
      expect(time).toBeTruthy();
      const qi = await call('qimen_basic', { year: 2024, month: 6, day: 21, hour: 10 });
      expect(qi).toMatch(/陰遁3局.*值符.*天蓬.*值使.*休門/su);
      for (const page of pages) {
        const html = (await readFile(path.join(root, page.file), 'utf8')).split('id="prompts"')[1].split('</section>')[0];
        const prompts = [...html.matchAll(/class="prompt-text">([^<]+)</g)].map(m => m[1]);
        const copyValues = [...html.matchAll(/data-copy-text="([^"]+)"/g)].map(m => m[1]);
        expect(new Set(prompts).size).toBe(4);
        expect(copyValues).toEqual(prompts);
        const boundary = prompts.find(prompt => prompt.includes('2017'));
        expect(boundary).toMatch(/生肖|zodiac animal/u);
        expect(boundary).toContain('calendar_convert');
        expect(boundary).toContain('bazi_basic');
        expect(html).toMatch(new RegExp(pillars.join('[、・, ]+'), 'u'));
        expect(html).toContain(time);
        expect(html).toMatch(/(?:陰|阴)遁[三3]局.*天蓬.*休[門门]/u);
        const table = [...html.matchAll(/<tbody>(.*?)<\/tbody>/gs)][0][1];
        const cells = [...table.matchAll(/<t[dh][^>]*>([^<]+)</g)].map(m => m[1]);
        expect(cells).toEqual(rows.flat());
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('公开示例来自同一真实工具出口，不是手写占位结果', async () => {
    expect(example.fictional).toBe(true);
    const server = createMingpanServer();
    const client = new Client({ name: 'site-proof-test', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      expect((await client.listTools()).tools).toHaveLength(example.toolCount);
      for (const saved of example.results) {
        const result = await client.callTool({ name: saved.name, arguments: example.input });
        expect(result.isError).toBeFalsy();
        const content = result.content as { type: string; text: string }[];
        expect(content.filter(item => item.type === 'text').map(item => item.text).join('\n')).toBe(saved.text);
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});
