import './site-directory.css';

const siteGroups = [
  {
    title: 'AI 与工程',
    sites: [
      { name: 'AGI 地图', href: 'https://agi.youngjunning.com/' },
      { name: 'Mastra 文档', href: 'https://mastra.youngjunning.com/' },
      { name: 'AI 系统面试手册', href: 'https://interview.youngjunning.com/' },
    ],
  },
  {
    title: '设计与方法',
    sites: [
      { name: '设计图鉴', href: 'https://design.youngjunning.com/' },
      { name: 'Joyally Design', href: 'https://joyally-design.youngjunning.com/' },
    ],
  },
  {
    title: '工具与产品',
    sites: [
      { name: 'JoyStack', href: 'https://joystack.youngjunning.com/' },
      { name: 'Owlet', href: 'https://owlet.youngjunning.com/' },
    ],
  },
  {
    title: '影像与生活',
    sites: [
      { name: '摇到档案', href: 'https://yao.youngjunning.com/' },
      { name: '棋棋', href: 'https://qiqi.youngjunning.com/' },
    ],
  },
] as const;

export default function SiteDirectory() {
  return <section className="site-directory" aria-labelledby="site-directory-title">
    <div className="site-directory-inner">
      <div className="site-directory-heading">
        <span className="site-directory-kicker">EXPLORE MORE</span>
        <h2 id="site-directory-title">更多站点</h2>
        <p>沿着不同主题，继续阅读与探索。</p>
      </div>
      <nav className="site-directory-grid" aria-label="俊宁的子站点">
        {siteGroups.map((group) => <div className="site-directory-group" key={group.title}>
          <h3>{group.title}</h3>
          <ul>{group.sites.map((site) => <li key={site.href}><a href={site.href} target="_blank" rel="noopener noreferrer">{site.name}<span aria-hidden="true">↗</span></a></li>)}</ul>
        </div>)}
      </nav>
    </div>
  </section>;
}
