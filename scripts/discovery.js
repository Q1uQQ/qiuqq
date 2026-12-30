'use strict';
const xml = value => require('hexo-util').escapeHTML(String(value));
hexo.extend.generator.register('discovery', function(locals) {
  const cfg = this.config;
  const url = p => xml(new URL(p, cfg.url + '/').href);
  const posts = locals.posts.sort('date', -1).toArray();
  const paths = new Set(['', ...posts.map(p=>p.path), ...locals.pages.toArray().map(p=>p.path)]);
  paths.delete('404.html');
  const header = '<?xml version="1.0" encoding="UTF-8"?>';
  const sitemap = header + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    [...paths].map(p=>'<url><loc>'+url(p)+'</loc></url>').join('\n') + '</urlset>';
  const items = posts.slice(0,20).map(p => {
    const link = url(p.path);
    const desc = p.description || require('hexo-util').stripHTML(p.excerpt || p.content || '').trim().slice(0,180);
    return `<item><title>${xml(p.title)}</title><link>${link}</link><guid>${link}</guid><pubDate>${p.date.toDate().toUTCString()}</pubDate><description>${xml(desc)}</description></item>`;
  });
  const rss = header + `<rss version="2.0"><channel><title>${xml(cfg.title)}</title><link>${url('')}</link><description>${xml(cfg.description)}</description>${items.join('\n')}</channel></rss>`;
  return [{path:'sitemap.xml',data:sitemap},{path:'rss.xml',data:rss}];
});

