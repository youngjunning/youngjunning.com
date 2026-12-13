import './site-directory.css';

const siteGroups = [
  {
    title: 'AI 与工程',
    description: '把新技术放进可理解的实践。',
    sites: [
      { name: 'AGI 地图', detail: '追踪 AI 领域的概念与脉络', href: 'https://agi.youngjunning.com/' },
      { name: 'Mastra 文档', detail: 'Agent 框架的中文实践资料', href: 'https://mastra.youngjunning.com/' },
      { name: 'AI 系统面试手册', detail: '系统梳理 AI 工程知识', href: 'https://interview.youngjunning.com/' },
    ],
  },
  {
    title: '设计与方法',
    description: '从观察、方法到可复用的界面。',
    sites: [
      { name: '设计图鉴', detail: '收集界面灵感与设计语言', href: 'https://design.youngjunning.com/' },
      { name: 'Joyally Design', detail: '面向产品的设计系统', href: 'https://joyally-design.youngjunning.com/' },
    ],
  },
  {
    title: '工具与产品',
    description: '让想法成为可以使用的东西。',
    sites: [
      { name: 'JoyStack', detail: '工程能力与工作流', href: 'https://joystack.youngjunning.com/' },
      { name: 'Owlet', detail: '轻量的个人效率工具', href: 'https://owlet.youngjunning.com/' },
    ],
  },
  {
    title: '影像与生活',
    description: '技术之外，继续记录与创造。',
    sites: [
      { name: '摇到档案', detail: '从随机地点出发的故事', href: 'https://yao.youngjunning.com/' },
      { name: '棋棋', detail: '一个独立的小小世界', href: 'https://qiqi.youngjunning.com/' },
    ],
  },
] as const;

const siteCount = siteGroups.reduce((count, group) => count + group.sites.length, 0);

export default function SiteDirectory() {
  return <section className="site-directory" aria-labelledby="site-directory-title">
    <div className="site-directory-inner">
      <div className="site-directory-heading">
        <div className="site-directory-eyebrow"><span className="site-directory-symbol" aria-hidden="true">✳</span><span>SITE ATLAS</span><span className="site-directory-total">{String(siteCount).padStart(2, '0')} / 站点索引</span></div>
        <h2 id="site-directory-title">继续探索，<br /><em>去往下一站。</em></h2>
        <p>从工程、设计到生活，沿着感兴趣的方向继续走。</p>
      </div>
      <nav className="site-directory-grid" aria-label="俊宁的子站点">
        {siteGroups.map((group, index) => <section className="site-directory-group" key={group.title} aria-labelledby={`site-directory-group-${index}`}>
          <div className="site-directory-group-heading"><span className="site-directory-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><div><h3 id={`site-directory-group-${index}`}>{group.title}</h3><p>{group.description}</p></div></div>
          <ul>{group.sites.map((site) => <li key={site.href}><a href={site.href} target="_blank" rel="noopener noreferrer"><span><strong>{site.name}</strong><small>{site.detail}</small></span><span className="site-directory-arrow" aria-hidden="true">↗</span></a></li>)}</ul>
        </section>)}
      </nav>
      <div className="site-directory-end" aria-hidden="true"><span>YOUNGJUNNING.COM</span><span>END OF INDEX</span></div>
    </div>
  </section>;
}
