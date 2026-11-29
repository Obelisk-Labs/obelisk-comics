const iconPaths = {
  search: 'M16 16l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  plus: 'M12 5v14M5 12h14',
  library: 'M4 4h4v16H4zM8 4h4v16H8zM14 5l4-1 3 15-4 1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  settings: 'M5 5v14M12 5v14M19 5v14M3 9h4M10 15h4M17 11h4',
}

function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  )
}

export function App() {
  return (
    <div className="app">
      <header className="library-header">
        <h1 id="library-title">Библиотека</h1>
        <div className="library-actions">
          <button className="icon-button" type="button" aria-label="Поиск" disabled>
            <Icon name="search" />
          </button>
          <button className="icon-button" type="button" aria-label="Импорт комиксов" disabled>
            <Icon name="plus" />
          </button>
        </div>
      </header>

      <main className="library" aria-labelledby="library-title">
        <div className="empty-library">
          <svg className="comic-mark" aria-hidden="true" viewBox="0 0 128 128" fill="none">
            <rect x="18" y="14" width="92" height="100" rx="12" />
            <path d="M28 24h72L28 63V24Z" fill="currentColor" stroke="none" />
            <path d="M100 35v38H30l70-38ZM28 83h72v21H28z" />
          </svg>
          <p>В библиотеке пока нет комиксов</p>
        </div>
      </main>

      <nav className="tab-bar" aria-label="Разделы приложения">
        <span className="tab" aria-current="page">
          <Icon name="library" />
          Библиотека
        </span>
        <button className="tab" type="button" disabled>
          <Icon name="folder" />
          Папки
        </button>
        <button className="tab" type="button" disabled>
          <Icon name="settings" />
          Настройки
        </button>
      </nav>
    </div>
  )
}
