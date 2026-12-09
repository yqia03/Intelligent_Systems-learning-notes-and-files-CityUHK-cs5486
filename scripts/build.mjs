import postcss from 'postcss';
import { buildMidterm } from './build-midterm.mjs';
import { buildAssignments } from './build-assignments.mjs';
import { collectReferences, cleanReferences, referenceBody, encodePath } from './references.mjs';
import { buildTextbook } from './build-textbook.mjs';
import { root, read, json, write, sha, weekForFilename, all, attr, set, text, norm, article, bookHeader, headings, esc, args, basePath, parse, serializeOuter, fs, path } from './lib.mjs';

const config = await json('site.config.json');
const base = basePath(args().base || process.env.BASE_PATH || config.base);
const url = p => base + p.replace(/^\/+/, '');
const manifest = await json('source/manifest.json');
if (manifest.weeks.length !== 12) throw new Error('Import all twelve weeks before building');
const docs = await Promise.all(manifest.weeks.map(async w => parse(await read(`source/weeks/${w.id}.html`))));
await fs.rm(path.join(root, 'dist'), { recursive: true, force: true });
await fs.mkdir(path.join(root, 'dist/assets/materials'), { recursive: true });
await fs.cp(path.join(root, 'source/assets'), path.join(root, 'dist/assets/materials'), { recursive: true });
await fs.cp(path.join(root, 'web'), path.join(root, 'dist/assets'), { recursive: true });

// Common original CSS is shared; week-specific extensions only load on that week.
const styles = docs.map(d => postcss.parse(text(all(d, n => n.tagName === 'style')[0])));
let sharedLength = 0;
while (styles[0].nodes[sharedLength] && styles.every(s => s.nodes[sharedLength]?.toString() === styles[0].nodes[sharedLength].toString())) sharedLength++;
function scopedCSS(nodes) {
  const css = postcss.root({ nodes: nodes.map(n => n.clone()) });
  css.walkAtRules('page', rule => rule.remove());
  css.walkRules(rule => {
    const selectors = postcss.list.comma(rule.selector).filter(s => !/^(?::root|html|body|main)(?:$|[.#[:])/.test(s.trim()) && !/(?:#ln-|\.ln-|\.(?:book-bar|book-brand|book-actions|book-layout|book-sidebar|book-footer|book-mark|book-label|toc|skip-link|sidebar-note|nav-label|panel-head|nav-tabs|fallback-navigation|page-links)\b)/.test(s));
    if (!selectors.length) rule.remove(); else rule.selector = selectors.map(s => `.lesson-content ${s}`).join(', ');
  });
  return css.toString();
}
await write('dist/assets/textbook.css', scopedCSS(styles[0].nodes.slice(0, sharedLength)));
for (const [i, w] of manifest.weeks.entries()) await write(`dist/assets/week-${w.id}.css`, scopedCSS(styles[i].nodes.slice(sharedLength)));

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#17645b"/><path d="M18 16h22a6 6 0 0 1 6 6v27H23a5 5 0 0 1-5-5V16Zm0 25h28M26 24h13M26 31h9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
await write('dist/assets/favicon.svg', icon);
const weekHref = w => url(`weeks/${w.id}/`);
function shell({ title, route, body, week, toc = '' }) {
  const topic = week?.kind === 'topic';
  const pageLabel = topic ? '期中复习' : `第 ${week?.id} 周`;
  const pageTitle = title === config.title ? title : `${title} · ${config.title}`;
  const courses = `<ol class="site-week-list">${manifest.weeks.map(w => `<li><a href="${weekHref(w)}" ${week?.id === w.id ? 'aria-current="page"' : ''}><span class="site-week-number">${w.id}</span><span>${esc(w.title)}</span></a></li>`).join('')}</ol>`;
  return `<!doctype html>
<html lang="zh-CN" data-base="${base}" data-week="${week?.id || ''}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(pageTitle)}</title><meta name="description" content="${esc(week?.subtitle || '个人整理的 CS5486 智能系统十二周学习资料：知识讲解、完整推导、例题、练习与答案。')}">
<link rel="canonical" href="${config.origin}${url(route)}"><link rel="icon" href="${url('assets/favicon.svg')}" type="image/svg+xml">
<script src="${url('assets/theme.js')}"></script>
${week ? `<link rel="stylesheet" href="${url('assets/textbook.css')}"><link rel="stylesheet" href="${url(`assets/week-${week.id}.css`)}">` : ''}
<link rel="stylesheet" href="${url('assets/site.css')}"><script type="module" src="${url('assets/app.js')}"></script>${topic ? `<script type="module" src="${url('assets/midterm.js')}"></script>` : ''}</head>
<body><a class="site-skip" href="#site-main" tabindex="0">跳至正文</a>
<header class="site-header"><a class="site-brand" href="${base}" aria-label="CS5486 智能系统学习手册"><span class="site-brand-mark" aria-hidden="true">CS</span><span><strong>5486</strong><span class="site-brand-label">智能系统学习手册</span></span></a>
<nav aria-label="网站导航" class="site-header-actions">${week ? `<button type="button" id="site-nav-open" aria-haspopup="dialog" aria-controls="site-navigation">目录</button>` : ''}<a href="${url('assignments/')}" class="site-assignment-entry" ${route.startsWith('assignments/') ? 'aria-current="page"' : ''}>作业</a><a href="https://github.com/${config.repository}" class="site-all-weeks">支持GitHub</a><button type="button" id="site-search-open"><span aria-hidden="true">⌕</span> 搜索<span class="site-key" aria-hidden="true">/</span></button><button type="button" id="site-theme" aria-label="切换主题">主题</button></nav></header>
${week ? `<div class="site-reading-layout">
<main id="site-main" tabindex="-1" class="site-main"><div class="site-reading-tools"><a href="${base}">课程首页</a><span>${topic ? '独立专题 · 至 MAXNET' : `第 ${week.id} / 12 周`}</span><button id="site-print" type="button">${topic ? '打印复习篇' : '打印本周'}</button></div><div class="site-progress-row"><span id="site-progress-label">阅读位置 0%</span><progress id="site-progress" max="100" value="0" aria-label="${pageLabel}阅读位置"></progress><button type="button" id="site-resume" hidden>继续上次阅读</button></div><noscript><details class="site-fallback-nav"><summary>课程与章节目录</summary><nav aria-label="十二周课程">${courses}</nav><nav aria-label="${pageLabel}章节">${toc}</nav></details></noscript>${body}</main></div>
<dialog id="site-navigation" aria-labelledby="site-navigation-title"><div class="site-navigation-head"><h2 id="site-navigation-title">目录</h2><button id="site-nav-close" type="button" aria-label="关闭目录">关闭 <kbd>Esc</kbd></button></div><div class="site-navigation-tabs" aria-label="选择目录"><button type="button" data-nav-tab="course" aria-pressed="true" aria-controls="site-nav-course">课程目录</button><button type="button" data-nav-tab="chapter" aria-pressed="false" aria-controls="site-nav-chapter">${topic ? '专题目录' : '本周目录'}</button></div><nav id="site-nav-course" aria-label="十二周课程">${courses}<p><a href="${url('midterm/')}" ${topic ? 'aria-current="page"' : ''}>期中复习 · 至 MAXNET</a></p><p><a href="${url('assignments/')}">课程作业与个人解答</a></p></nav><nav id="site-nav-chapter" aria-label="${pageLabel}章节" hidden>${toc}</nav></dialog>` : `<main id="site-main" tabindex="-1" class="site-page">${body}</main>`}
<footer class="site-footer"><p><strong>CS5486 智能系统学习手册</strong><br>个人整理的学习资料 · 从问题出发，理解每一步。</p><nav aria-label="页脚导航"><a href="${url('assignments/')}">课程作业</a><a href="${url('sources/')}">References</a><a href="${url('about/')}">关于与许可</a><a href="https://github.com/${config.repository}">GitHub</a></nav></footer>
<dialog id="site-search" aria-labelledby="site-search-title"><div class="site-search-top"><h2 id="site-search-title">搜索学习手册</h2><button type="button" id="site-search-close" aria-label="关闭搜索">关闭 <kbd>Esc</kbd></button></div><form id="site-search-form" role="search"><label for="site-search-input">关键词或周次</label><input id="site-search-input" type="search" placeholder="例如：感知机、SVM、Assignment 2" autocomplete="off"><button type="submit">搜索</button></form><p class="site-search-hint">支持中文、英文术语、周次及 Assignment 作业，也可以搜索折叠答案。</p><p id="site-search-status" role="status" aria-live="polite">输入关键词开始搜索</p><ol id="site-search-results"></ol></dialog>
<noscript><p class="site-noscript">正文、目录和折叠答案可直接阅读。全文搜索、主题选择与阅读位置保存需要启用 JavaScript。</p></noscript>
</body></html>`;
}

const references = new Map(), external = new Map(), searchIndex = [];
const weekOutputs = [];
for (const [i, w] of manifest.weeks.entries()) {
  const doc = docs[i], body = article(doc);
  collectReferences(body, w.id, references, external);
  cleanReferences(body, url('sources/'));
  for (const n of all(body)) {
    if (n.tagName === 'img') set(n, 'src', url(`assets/materials/${path.posix.basename(attr(n, 'src'))}`));
    if (n.tagName === 'a') {
      const href = attr(n, 'href') || '';
      const textbookLink = /^(?:\.\/)?([^/#]+\.html)(#.*)?$/.exec(href);
      const targetWeek = textbookLink && weekForFilename(manifest.weeks, textbookLink[1]);
      if (targetWeek) {
        set(n, 'href', weekHref(targetWeek) + (textbookLink[2] || ''));
        continue;
      }

    }
  }
  // WebKit does not consistently constrain MathML's intrinsic inline width.
  // An HTML scroll container preserves every MathML node while containing it.
  for (const math of all(body, n => n.tagName === 'math' && attr(n, 'display') === 'inline')) {
    const parent = math.parentNode;
    const wrapper = { nodeName: 'span', tagName: 'span', attrs: [{ name: 'class', value: 'site-inline-math' }], namespaceURI: 'http://www.w3.org/1999/xhtml', childNodes: [math], parentNode: parent };
    parent.childNodes[parent.childNodes.indexOf(math)] = wrapper;
    math.parentNode = wrapper;
  }
  // Sections and answer blocks form independent search passages.
  const records = [];
  let trail = [], active = null;
  const ids = new Set(all(doc, n => attr(n, 'id')).map(n => attr(n, 'id')));
  function record(anchor, title, breadcrumb, aliases = []) {
    const value = { week: w.id, weekTitle: w.title, title, breadcrumb: breadcrumb.join(' › '), href: weekHref(w) + '#' + anchor, aliases, text: '' };
    records.push(value); return value;
  }
  active = record('page-title', w.title, []);
  function indexNode(n) {
    if (n.nodeName === '#text') { active.text += n.value; return; }
    if (['style', 'script'].includes(n.tagName)) return;
    const saved = n.tagName === 'details' ? { active, trail: [...trail] } : null;
    if (/^h[2-4]$/.test(n.tagName || '')) {
      const title = norm(text(n)), level = Number(n.tagName[1]);
      trail = trail.filter(t => t.level < level); trail.push({ level, title });
      const aliases = (attr(n, 'data-aliases') || '').split('|').map(norm).filter(Boolean);
      active = record(attr(n, 'id'), title, trail.map(t => t.title), aliases);
    } else if (saved) {
      if (!attr(n, 'id')) {
        const seed = 'answer-' + sha(`${active.href}:${norm(text(n))}`).slice(0, 12);
        let key = seed, suffix = 2; while (ids.has(key)) key = `${seed}-${suffix++}`;
        set(n, 'id', key); ids.add(key);
      }
      active = record(attr(n, 'id'), `答案 · ${trail.at(-1)?.title || w.title}`, trail.map(t => t.title));
    }
    for (const child of n.childNodes || []) indexNode(child);
    if (/^(p|li|td|tr|div|summary|h[1-6])$/.test(n.tagName || '')) active.text += ' ';
    if (saved) { active = saved.active; trail = saved.trail; }
  }
  indexNode(body);
  const passages = records.map(r => ({ ...r, text: norm(r.text) }));
  for (const [position, passage] of passages.entries()) {
    if (passage.text !== passage.title || !passage.breadcrumb) continue;
    // A heading directly followed by a subheading has no paragraph of its own.
    // Use a verbatim excerpt from its first substantive child for its preview.
    const child = passages.slice(position + 1).find(r => r.breadcrumb.startsWith(passage.breadcrumb + ' › ') && r.text !== r.title && r.text);
    if (child) {
      const excerpt = child.text.startsWith(child.title) ? child.text.slice(child.title.length).trim() : child.text;
      passage.text = `${passage.title} ${excerpt.slice(0, 600)}`;
    }
  }
  searchIndex.push(...passages.filter(r => r.text));
  const toc = `<ol class="site-chapter-list">${headings(doc).map(h => `<li class="site-toc-level-${h.tagName[1]}"><a href="#${esc(attr(h, 'id'))}">${esc(norm(text(h)))}</a></li>`).join('')}</ol>`;
  const adjacent = `<nav class="site-adjacent" aria-label="前后周导航">${i > 0 ? `<a rel="prev" href="${weekHref(manifest.weeks[i - 1])}"><span>← 上一周 · ${manifest.weeks[i - 1].id}</span><strong>${esc(manifest.weeks[i - 1].title)}</strong></a>` : '<span></span>'}${i < 11 ? `<a rel="next" href="${weekHref(manifest.weeks[i + 1])}"><span>下一周 · ${manifest.weeks[i + 1].id} →</span><strong>${esc(manifest.weeks[i + 1].title)}</strong></a>` : `<a href="${base}#curriculum"><span>完成十二周</span><strong>返回课程目录 →</strong></a>`}</nav>`;
  await write(`dist/weeks/${w.id}/index.html`, shell({ title: `第 ${w.id} 周｜${w.title}`, route: `weeks/${w.id}/`, week: w, toc, body: `<div class="lesson-content">${serializeOuter(bookHeader(doc))}${serializeOuter(body)}</div>${adjacent}` }));
  weekOutputs.push({ id: w.id, href: weekHref(w), title: w.title, headings: headings(doc).map(n => ({ id: attr(n, 'id'), title: norm(text(n)), level: Number(n.tagName[1]) })) });
}

const totals = docs.reduce((counts, doc) => {
  for (const node of all(article(doc))) {
    if (node.tagName === 'h2') counts.chapters++;
    if (node.tagName === 'details') counts.answers++;
  }
  return counts;
}, { weeks: docs.length, chapters: 0, answers: 0 });
const cards = manifest.weeks.map(w => `<li><a class="site-week-card" href="${weekHref(w)}" data-card-week="${w.id}"><div class="site-card-top"><span>第 ${w.id} 周</span><span class="site-card-arrow" aria-hidden="true">↗</span></div><h3>${esc(w.title)}</h3><p>${esc(w.subtitle)}</p><div class="site-card-bottom"><span>${(w.editorial?.counts || w.baseline.counts).h2} 章 · ${(w.editorial?.counts || w.baseline.counts).details} 处练习与补充</span><span class="site-card-progress" data-progress-week="${w.id}">开始阅读</span></div></a></li>`).join('');
const finalMaterials = [
  ['CS5486_Final_Integrated_Cheatsheet_A4.pdf', '综合版（A4 PDF）'],
  ['CS5486_Final_Three_Model_Groups_Cheatsheet_A4.pdf', '三类模型专题版（A4 PDF）'],
  ['CS5486_Cheatsheet_Color_Minimal_Margins_LaTeX.zip', 'LaTeX 源码包（ZIP）'],
];
await fs.cp(path.join(root, 'materials/final'), path.join(root, 'dist/materials/final'), { recursive: true });
const finalLinks = finalMaterials.map(([name, label]) =>
  `<a class="site-secondary" href="${url(`materials/final/${name}`)}">${label}</a>`
).join('');
const finalSection = `<section id="final-cheatsheet" class="site-reading-note" aria-labelledby="final-cheatsheet-title">
<h2 id="final-cheatsheet-title">期末速查表（Final Cheatsheet）</h2>
<div class="site-hero-actions">${finalLinks}</div>
</section>`;
await write('dist/index.html', shell({ title: config.title, route: '', body: `<section class="site-hero"><p class="site-eyebrow">CS5486 · INTELLIGENT SYSTEMS</p><h1>智能系统<br><span>学习手册</span></h1><p class="site-hero-description">从一个阈值神经元开始。先看模型怎样学习和分类，再用能量、模糊规则与群体搜索解决问题。</p><div class="site-hero-actions"><a class="site-primary" href="${weekHref(manifest.weeks[0])}">从第 01 周开始 <span aria-hidden="true">→</span></a><a class="site-secondary" data-midterm-entry href="${url('midterm/')}">期中复习 · 至 MAXNET</a><a class="site-secondary" data-assignments-entry href="${url('assignments/')}">课程作业与个人解答</a><a class="site-secondary" href="${url('textbook/')}">便携版教材</a><a id="site-continue" class="site-secondary" href="#curriculum" hidden>继续上次阅读</a></div><p class="site-personal">个人整理的学习资料 · 无需登录 · 进度保存在本机</p><div class="site-hero-stats"><div><strong data-stat="weeks">${totals.weeks}</strong><span>周课程</span></div><div><strong data-stat="chapters">${totals.chapters}</strong><span>个知识章节</span></div><div><strong data-stat="answers">${totals.answers}</strong><span>处练习与补充</span></div></div></section>${finalSection}<section id="curriculum" class="site-curriculum"><div class="site-section-heading"><div><p class="site-eyebrow">课程目录</p><h2>十二周教材</h2></div><p>先理解，再试着自己算一遍。</p></div><ol class="site-card-grid">${cards}</ol></section><section class="site-reading-note"><h2>怎么读这本书</h2><p>先读每周的讲解和算例。做完理解检查，再展开解析，看哪一步需要重读。遇到陌生术语，试着用右上角的搜索找回定义。</p><p>周次按知识顺序编排，不是授课日历。评级表示内容对理解和应用的作用，不代表考试概率。课件、教程与论文可从<a href="${url('sources/#course-archive')}">课程材料归档</a>打开。</p></section>` }));

const midterm = await buildMidterm({ shell, url, manifest, references, external, searchIndex });
const assignments = await buildAssignments({ shell, url, searchIndex, repository: config.repository });
await buildTextbook();
const materialCatalog = await json('materials/catalog.json');
const bibliography = referenceBody({
  refs:references, external, catalog:materialCatalog, back:base,
  linkFor:p=>p ? url(encodePath(p)) : `https://github.com/${config.repository}/tree/main/materials`,
  contextFor:o=>`<a href="${url(o.week === 'midterm' ? 'midterm/' : `weeks/${o.week}/`)}#${esc(o.anchor)}">${o.week === 'midterm' ? '期中复习' : `第 ${o.week} 周`}</a>`
});
await write('dist/sources/index.html', shell({ title:'References（参考资料）', route:'sources/', body:bibliography }));
await write('dist/about/index.html', shell({ title: '关于与许可', route: 'about/', body: `<div class="site-document"><p class="site-eyebrow">关于本站</p><h1>为理解而整理</h1><p class="site-lead">CS5486 智能系统学习手册是一份个人整理的中文学习资料，关键术语保留英文。本站不是官方课程网站。</p><h2>教材内容</h2><p>全书分十二周，按概念之间的依赖排序。另有一篇截至 MAXNET 的期中复习和课程作业。各章的参考资料收录在全书末尾。</p><h2>许可范围</h2><p>新编写的网站程序、构建脚本及界面样式采用 MIT License。教材正文、课程截图、第三方图文、引用与原教材样式不因网站代码许可而获得 MIT 授权；其权利归原权利人所有。已知来源沿用原教材标注，未明确提供再分发许可的内容不宣称已获得该许可。原始课程资料在仓库 <a href="https://github.com/${config.repository}/tree/main/materials">materials 目录</a>归档，作业题面和个人完成记录在<a href="${url('assignments/')}">课程作业</a>中查阅。</p><p>详细文件范围与说明见仓库中的 LICENSE 和 THIRD_PARTY_NOTICES.md。</p><h2>阅读位置与隐私</h2><p>主题及阅读位置仅保存于当前浏览器，不上传至服务器，也不跨设备同步。清除浏览器站点数据会重置记录。本站没有账号系统或分析追踪脚本；托管服务可能记录常规访问日志。</p><h2>更新与反馈</h2><p>教材可按周重新导入、验证和发布。发现问题时，请附周次、小节链接、问题描述与可核对依据，提交至<a href="https://github.com/${config.repository}/issues">GitHub Issues</a>。</p></div>` }));
await write('dist/404.html', shell({ title: '未找到页面', route: '404.html', body: `<div class="site-document"><p class="site-eyebrow">404</p><h1>这个页面暂时找不到</h1><p>可以返回课程目录，或搜索你正在查阅的知识点。</p><a class="site-primary" href="${base}">返回课程首页 →</a></div>` }));
await write('dist/search-index.json', JSON.stringify(searchIndex));
await write('dist/site-manifest.json', { base, weeks: weekOutputs, topics: [{ id: midterm.id, blocks: midterm.blocks.length, examples: midterm.examples }], assignments, references: [...references.values()] });
await write('dist/.nojekyll', '');
await write('dist/robots.txt', `User-agent: *\nAllow: ${base}\nSitemap: ${config.origin}${url('sitemap.xml')}\n`);
await write('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', 'sources/', 'about/', 'midterm/', 'assignments/', ...assignments.map(a => `assignments/${a.id}/`), ...manifest.weeks.map(w => `weeks/${w.id}/`)].map(r => `<url><loc>${config.origin}${url(r)}</loc></url>`).join('')}</urlset>`);
await write('output/external-links.json', [...external.keys()].sort());
console.log(`Built ${manifest.weeks.length} weeks, ${searchIndex.length} search passages, ${references.size} source references at ${base}`);
