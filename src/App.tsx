import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  Aperture,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Cloud,
  CloudUpload,
  Command,
  FolderOpen,
  HardDrive,
  Home,
  Images,
  Menu,
  Plus,
  ScanFace,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  BrowserRouter,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';

type LensEvent = {
  id: string;
  name: string;
  type: string;
  date: string;
  venue: string;
  status: 'UPCOMING' | 'LIVE' | 'PROCESSING' | 'DELIVERED';
  photos: number;
};

const initialEvents: LensEvent[] = [
  {
    id: 'demo-01',
    name: 'The Wedding Celebration',
    type: 'Wedding',
    date: '2026-12-19',
    venue: 'Patna, Bihar',
    status: 'UPCOMING',
    photos: 0,
  },
  {
    id: 'demo-02',
    name: 'Mehendi Evening',
    type: 'Mehendi',
    date: '2026-12-24',
    venue: 'Patna, Bihar',
    status: 'UPCOMING',
    photos: 0,
  },
  {
    id: 'demo-03',
    name: 'Engagement Stories',
    type: 'Engagement',
    date: '2026-12-28',
    venue: 'Patna, Bihar',
    status: 'PROCESSING',
    photos: 0,
  },
];

const navItems = [
  { label: 'Overview', to: '/', icon: Home },
  { label: 'Events', to: '/events', icon: CalendarDays },
  { label: 'Live Connect', to: '/live-connect', icon: Camera },
  { label: 'CatEye AI', to: '/cateye', icon: ScanFace },
  { label: 'Galleries', to: '/galleries', icon: Images },
];

const pageTitles: Record<string, string> = {
  '/': 'Overview',
  '/events': 'Events',
  '/live-connect': 'Live Connect',
  '/cateye': 'CatEye AI',
  '/galleries': 'Galleries',
  '/settings': 'Settings',
};

function formatDate(value: string) {
  if (!value) return 'Date not set';
  return new Date(value + 'T12:00:00').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function StatusBadge({ status }: { status: LensEvent['status'] }) {
  const labels: Record<LensEvent['status'], string> = {
    UPCOMING: 'Upcoming',
    LIVE: 'Live event',
    PROCESSING: 'Processing',
    DELIVERED: 'Delivered',
  };

  return (
    <span className={'status-badge status-' + status.toLowerCase()}>
      <span className="status-dot" />
      {labels[status]}
    </span>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Workspace />
    </BrowserRouter>
  );
}

function Workspace() {
  const location = useLocation();
  const navigate = useNavigate();
  const [events, setEvents] = useState(initialEvents);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newEventOpen, setNewEventOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const currentTitle = pageTitles[location.pathname] ?? (
    location.pathname.startsWith('/events/') ? 'Event workspace' : 'FRAMVIX Lens'
  );

  const handleCreateEvent = (event: Omit<LensEvent, 'id' | 'photos' | 'status'>) => {
    const created: LensEvent = {
      ...event,
      id: 'event-' + Date.now().toString(),
      photos: 0,
      status: 'UPCOMING',
    };
    setEvents((current) => [created, ...current]);
    setNewEventOpen(false);
    setNotice('Event added to this local preview.');
    navigate('/events');
    window.setTimeout(() => setNotice(''), 3200);
  };

  return (
    <div className="lens-app">
      <aside className="desktop-sidebar">
        <Brand />
        <div className="sidebar-caption">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}
            >
              <item.icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              {item.to === '/live-connect' && <span className="nav-live-indicator" />}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-caption sidebar-caption-spaced">STUDIO</div>
        <NavLink
          to="/settings"
          className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}
        >
          <Settings2 size={18} strokeWidth={1.8} />
          <span>Settings</span>
        </NavLink>

        <div className="sidebar-bottom">
          <div className="sidebar-storage-card">
            <div className="storage-icon"><HardDrive size={17} /></div>
            <div>
              <strong>Google Drive</strong>
              <span>Not connected yet</span>
            </div>
            <span className="storage-dot" />
          </div>
          <div className="profile-row">
            <div className="profile-avatar">F</div>
            <div className="profile-copy">
              <strong>FRAMVIX Studio</strong>
              <span>Studio workspace</span>
            </div>
            <ChevronDown size={15} />
          </div>
        </div>
      </aside>

      {menuOpen && (
        <div className="mobile-menu-backdrop" onClick={() => setMenuOpen(false)}>
          <aside className="mobile-menu" onClick={(event) => event.stopPropagation()}>
            <div className="mobile-menu-head">
              <Brand />
              <button className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Close menu">
                <X size={19} />
              </button>
            </div>
            <nav className="sidebar-nav" aria-label="Mobile navigation">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}
                >
                  <item.icon size={18} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
              <NavLink
                to="/settings"
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}
              >
                <Settings2 size={18} />
                <span>Settings</span>
              </NavLink>
            </nav>
          </aside>
        </div>
      )}

      <div className="workspace-main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu-trigger" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <span>FRAMVIX LENS</span>
              <ChevronRight size={13} />
              <strong>{currentTitle}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <span className="preview-chip"><span /> Preview workspace</span>
            <button className="avatar-button" aria-label="Studio profile">F</button>
          </div>
        </header>

        <main className="page-content">
          <div className="preview-notice">
            <CircleAlert size={16} />
            <span><strong>Preview mode</strong> — sample events only. Drive, camera and AI services are not connected yet.</span>
          </div>

          {notice && <div className="toast-notice"><Check size={15} />{notice}</div>}

          <Routes>
            <Route
              path="/"
              element={<DashboardPage events={events} onNewEvent={() => setNewEventOpen(true)} />}
            />
            <Route
              path="/events"
              element={<EventsPage events={events} onNewEvent={() => setNewEventOpen(true)} />}
            />
            <Route path="/events/:id" element={<EventDetailPage events={events} />} />
            <Route path="/live-connect" element={<LiveConnectPage />} />
            <Route path="/cateye" element={<CatEyePage events={events} />} />
            <Route path="/galleries" element={<GalleriesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Primary navigation">
        {navItems.slice(0, 4).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) => 'mobile-nav-item' + (isActive ? ' active' : '')}
          >
            <item.icon size={19} strokeWidth={1.8} />
            <span>{item.label === 'Overview' ? 'Home' : item.label === 'Live Connect' ? 'Live' : item.label}</span>
          </NavLink>
        ))}
      </nav>

      {newEventOpen && (
        <NewEventDialog
          onClose={() => setNewEventOpen(false)}
          onSubmit={handleCreateEvent}
        />
      )}
    </div>
  );
}

function Brand() {
  return (
    <div className="brand-lockup">
      <div className="brand-symbol"><Aperture size={23} strokeWidth={1.65} /></div>
      <div className="brand-wordmark">
        <strong>FRAMVIX <span>LENS</span></strong>
        <small>PHOTO WORKSPACE</small>
      </div>
    </div>
  );
}

function PageIntro({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-intro">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action && <div className="page-intro-action">{action}</div>}
    </div>
  );
}

function MetricCard({
  label,
  value,
  helper,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  helper: string;
  icon: typeof Camera;
  tone: 'green' | 'copper' | 'ink' | 'blue';
}) {
  return (
    <div className="metric-card">
      <div className={'metric-icon tone-' + tone}><Icon size={18} strokeWidth={1.8} /></div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-helper">{helper}</div>
    </div>
  );
}

function DashboardPage({
  events,
  onNewEvent,
}: {
  events: LensEvent[];
  onNewEvent: () => void;
}) {
  const navigate = useNavigate();
  const upcomingEvents = events.filter((event) => event.status !== 'DELIVERED').slice(0, 3);

  return (
    <>
      <section className="welcome-panel">
        <div className="welcome-copy">
          <div className="eyebrow welcome-eyebrow"><Sparkles size={13} /> YOUR PHOTOGRAPHY WORKSPACE</div>
          <h1>Every frame.<br /><em>Found in seconds.</em></h1>
          <p>One calm place to run your live events, discover guest photos and deliver every story.</p>
          <div className="welcome-actions">
            <button className="button-primary" onClick={onNewEvent}><Plus size={17} /> Create event</button>
            <button className="button-quiet" onClick={() => navigate('/live-connect')}>Open Live Connect <ArrowUpRight size={15} /></button>
          </div>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-core"><Aperture size={54} strokeWidth={1.1} /></div>
          <span className="art-caption">FRAMVIX / LENS</span>
          <span className="art-index">01 — STUDIO SYSTEM</span>
        </div>
      </section>

      <section className="metrics-grid">
        <MetricCard label="Events in workspace" value={String(events.length).padStart(2, '0')} helper="Sample records" icon={CalendarDays} tone="green" />
        <MetricCard label="Live uploads" value="00" helper="Camera not connected" icon={CloudUpload} tone="copper" />
        <MetricCard label="Photos indexed" value="00" helper="CatEye engine not connected" icon={ScanFace} tone="blue" />
        <MetricCard label="Drive storage" value="—" helper="Connect Google Drive" icon={HardDrive} tone="ink" />
      </section>

      <section className="content-grid">
        <div className="panel events-panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">YOUR SCHEDULE</div>
              <h2>Upcoming events</h2>
            </div>
            <button className="text-link" onClick={() => navigate('/events')}>All events <ArrowRight size={14} /></button>
          </div>
          <div className="event-list">
            {upcomingEvents.length === 0 ? (
              <EmptyState icon={CalendarDays} title="No events yet" description="Create your first event to get the workspace moving." />
            ) : upcomingEvents.map((event) => (
              <button key={event.id} className="event-row" onClick={() => navigate('/events/' + event.id)}>
                <div className="event-date">
                  <strong>{new Date(event.date + 'T12:00:00').toLocaleDateString('en-IN', { day: '2-digit' })}</strong>
                  <span>{new Date(event.date + 'T12:00:00').toLocaleDateString('en-IN', { month: 'short' })}</span>
                </div>
                <div className="event-main">
                  <strong>{event.name}</strong>
                  <span>{event.type} <i /> {event.venue || 'Venue not added'}</span>
                </div>
                <StatusBadge status={event.status} />
                <ChevronRight className="event-chevron" size={17} />
              </button>
            ))}
          </div>
        </div>

        <div className="panel activity-panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">QUICK ACCESS</div>
              <h2>Studio tools</h2>
            </div>
            <span className="panel-icon"><Command size={17} /></span>
          </div>
          <button className="tool-row" onClick={() => navigate('/cateye')}>
            <span className="tool-icon tool-purple"><ScanFace size={18} /></span>
            <span><strong>CatEye AI</strong><small>Find photos by face</small></span>
            <ArrowUpRight size={16} />
          </button>
          <button className="tool-row" onClick={() => navigate('/live-connect')}>
            <span className="tool-icon tool-copper"><Camera size={18} /></span>
            <span><strong>Live Connect</strong><small>Camera-to-gallery uploads</small></span>
            <ArrowUpRight size={16} />
          </button>
          <button className="tool-row" onClick={() => navigate('/galleries')}>
            <span className="tool-icon tool-green"><Images size={18} /></span>
            <span><strong>Smart Galleries</strong><small>Client photo delivery</small></span>
            <ArrowUpRight size={16} />
          </button>
          <div className="tools-footnote"><ShieldCheck size={14} /> Private by design. Originals stay yours.</div>
        </div>
      </section>

      <section className="bottom-feature-grid">
        <div className="feature-card feature-live">
          <div className="feature-topline"><span className="feature-tag"><Wifi size={12} /> CAMERA PIPELINE</span><span className="feature-number">01</span></div>
          <div className="feature-icon"><Camera size={21} /></div>
          <h3>From camera<br />to live gallery.</h3>
          <p>Bring supported camera transfers into one reliable queue, with progress and recovery built in.</p>
          <button className="feature-link" onClick={() => navigate('/live-connect')}>Explore Live Connect <ArrowRight size={15} /></button>
        </div>
        <div className="feature-card feature-ai">
          <div className="feature-topline"><span className="feature-tag"><ScanFace size={12} /> PHOTO DISCOVERY</span><span className="feature-number">02</span></div>
          <div className="feature-icon"><Sparkles size={21} /></div>
          <h3>Every guest finds<br />their moments.</h3>
          <p>Event-scoped face matching helps guests find their photographs with a selfie and clear consent.</p>
          <button className="feature-link" onClick={() => navigate('/cateye')}>Explore CatEye AI <ArrowRight size={15} /></button>
        </div>
      </section>
    </>
  );
}

function EventsPage({ events, onNewEvent }: { events: LensEvent[]; onNewEvent: () => void }) {
  const [search, setSearch] = useState('');
  const filteredEvents = useMemo(
    () => events.filter((event) => (event.name + ' ' + event.type + ' ' + event.venue).toLowerCase().includes(search.toLowerCase())),
    [events, search]
  );
  const navigate = useNavigate();

  return (
    <>
      <PageIntro
        eyebrow="STUDIO SCHEDULE"
        title="Your events."
        description="Set up each celebration once. Keep its cameras, photos and guest gallery connected."
        action={<button className="button-primary" onClick={onNewEvent}><Plus size={17} /> New event</button>}
      />
      <div className="filter-toolbar">
        <div className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search events or venues" /></div>
        <span className="result-count">{filteredEvents.length} events</span>
      </div>
      <div className="events-grid">
        {filteredEvents.map((event) => (
          <button key={event.id} className="event-card" onClick={() => navigate('/events/' + event.id)}>
            <div className="event-card-top">
              <span className="event-card-icon"><Images size={19} /></span>
              <StatusBadge status={event.status} />
            </div>
            <div className="event-card-type">{event.type}</div>
            <h3>{event.name}</h3>
            <div className="event-card-meta"><CalendarDays size={14} /> {formatDate(event.date)}</div>
            <div className="event-card-meta"><Users size={14} /> {event.venue || 'Venue not added'}</div>
            <div className="event-card-footer"><span>{event.photos} photos indexed</span><ArrowUpRight size={16} /></div>
          </button>
        ))}
        {filteredEvents.length === 0 && <EmptyState icon={Search} title="No matching events" description="Try another name or create a new event." />}
      </div>
    </>
  );
}

function EventDetailPage({ events }: { events: LensEvent[] }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const event = events.find((item) => item.id === id);

  if (!event) {
    return <EmptyState icon={FolderOpen} title="Event not found" description="This event may have been removed from the local preview." action={<button className="button-primary" onClick={() => navigate('/events')}>Back to events</button>} />;
  }

  return (
    <>
      <button className="back-link" onClick={() => navigate('/events')}>← All events</button>
      <PageIntro eyebrow={event.type.toUpperCase()} title={event.name} description={formatDate(event.date) + ' · ' + (event.venue || 'Venue not added')} />
      <div className="event-detail-grid">
        <div className="panel detail-panel">
          <div className="panel-heading"><div><div className="eyebrow">EVENT WORKSPACE</div><h2>Event setup</h2></div><StatusBadge status={event.status} /></div>
          <div className="detail-line"><span>Event date</span><strong>{formatDate(event.date)}</strong></div>
          <div className="detail-line"><span>Location</span><strong>{event.venue || 'Not set'}</strong></div>
          <div className="detail-line"><span>Media indexed</span><strong>{event.photos} photos</strong></div>
          <div className="detail-line"><span>Original storage</span><strong>Google Drive not connected</strong></div>
        </div>
        <div className="panel detail-panel">
          <div className="eyebrow">NEXT STEPS</div>
          <h2 className="detail-title">Bring this event to life.</h2>
          <p className="muted-copy">Connect the camera pipeline, then enable private photo discovery for guests.</p>
          <button className="tool-row" onClick={() => navigate('/live-connect')}><span className="tool-icon tool-copper"><Camera size={18} /></span><span><strong>Set up Live Connect</strong><small>Choose a camera and transfer route</small></span><ArrowRight size={16} /></button>
          <button className="tool-row" onClick={() => navigate('/cateye')}><span className="tool-icon tool-purple"><ScanFace size={18} /></span><span><strong>Set up CatEye AI</strong><small>Review face discovery workflow</small></span><ArrowRight size={16} /></button>
        </div>
      </div>
    </>
  );
}

const cameras = [
  { name: 'Nikon Z5II', maker: 'Nikon', level: 'Best first FTP prototype', detail: 'Native Wi-Fi FTP auto-transfer is the first path to validate.' },
  { name: 'Nikon Z50', maker: 'Nikon', level: 'Wireless import route', detail: 'Validate SnapBridge transfer quality separately from original delivery.' },
  { name: 'LUMIX S5', maker: 'Panasonic', level: 'Wireless / USB route', detail: 'Validate LUMIX Sync and USB import workflows independently.' },
  { name: 'Nikon D7200', maker: 'Nikon', level: 'USB / optional WT-7', detail: 'Do not assume native FTP; test USB/PTP before extra hardware.' },
];

function LiveConnectPage() {
  const [camera, setCamera] = useState('Nikon Z5II');
  const [connection, setConnection] = useState<'wifi' | 'usb'>('wifi');
  const selectedCamera = cameras.find((item) => item.name === camera) ?? cameras[0];

  return (
    <>
      <PageIntro
        eyebrow="LIVE CAMERA PIPELINE"
        title="Live Connect."
        description="Bring each supported camera into the event gallery with a reliable queue, transfer status and recovery."
        action={<span className="status-badge status-neutral"><span className="status-dot" /> Receiver not running</span>}
      />
      <div className="live-summary-grid">
        <div className="live-summary-card"><span className="summary-icon"><Camera size={18} /></span><small>CAMERAS</small><strong>04</strong><span>Compatibility targets</span></div>
        <div className="live-summary-card"><span className="summary-icon"><CloudUpload size={18} /></span><small>UPLOAD QUEUE</small><strong>00</strong><span>No active transfers</span></div>
        <div className="live-summary-card"><span className="summary-icon"><Zap size={18} /></span><small>GALLERY SYNC</small><strong>Idle</strong><span>Waiting for receiver</span></div>
      </div>

      <div className="live-layout">
        <section className="panel live-config-panel">
          <div className="panel-heading">
            <div><div className="eyebrow">CAMERA SETUP</div><h2>Choose a camera</h2></div>
            <span className="panel-icon"><Settings2 size={17} /></span>
          </div>
          <div className="camera-list">
            {cameras.map((item) => (
              <button key={item.name} className={'camera-option' + (camera === item.name ? ' selected' : '')} onClick={() => setCamera(item.name)}>
                <span className="camera-option-icon"><Camera size={18} /></span>
                <span className="camera-option-copy"><strong>{item.name}</strong><small>{item.level}</small></span>
                {camera === item.name && <span className="selected-check"><Check size={13} /></span>}
              </button>
            ))}
          </div>
          <div className="connection-picker">
            <div className="eyebrow">CONNECTION TYPE</div>
            <div className="connection-options">
              <button className={connection === 'wifi' ? 'chosen' : ''} onClick={() => setConnection('wifi')}><Wifi size={17} /> Wi-Fi / FTP</button>
              <button className={connection === 'usb' ? 'chosen' : ''} onClick={() => setConnection('usb')}><Smartphone size={17} /> USB / OTG</button>
            </div>
          </div>
          <div className="camera-guidance">
            <div className="guidance-heading"><BadgeCheck size={16} /> Integration note</div>
            <p>{selectedCamera.detail}</p>
            <span>{connection === 'wifi' ? 'Wireless adapter selected' : 'USB/OTG adapter selected'} · Not connected</span>
          </div>
        </section>

        <section className="panel receiver-panel">
          <div className="receiver-visual"><div className="receiver-ring"><Wifi size={27} /></div><span className="receiver-status-dot" /></div>
          <div className="eyebrow">RECEIVER STATUS</div>
          <h2>Ready when you are.</h2>
          <p>The Live Connect receiver is not installed yet. This workspace is ready to connect once the first camera adapter is built and tested.</p>
          <div className="receiver-checklist">
            <div><span className="check-muted"><Check size={12} /></span> Camera profile selected</div>
            <div><span className="check-muted"><Clock3 size={12} /></span> Receiver service not installed</div>
            <div><span className="check-muted"><Cloud size={12} /></span> Google Drive not connected</div>
          </div>
          <span className="button-disabled"><Wifi size={15} /> Connection unavailable in preview</span>
        </section>
      </div>
    </>
  );
}

function CatEyePage({ events }: { events: LensEvent[] }) {
  const [selectedEvent, setSelectedEvent] = useState(events[0]?.id ?? '');
  const selected = events.find((event) => event.id === selectedEvent);

  return (
    <>
      <PageIntro
        eyebrow="AI PHOTO DISCOVERY"
        title="CatEye AI."
        description="A guest shares a selfie, CatEye finds possible matching moments inside that event's gallery."
        action={<span className="status-badge status-neutral"><span className="status-dot" /> AI engine not connected</span>}
      />
      <div className="cateye-hero">
        <div className="cateye-hero-mark"><ScanFace size={34} strokeWidth={1.4} /></div>
        <div className="cateye-hero-copy">
          <div className="eyebrow">EVENT-BASED FACE DISCOVERY</div>
          <h2>Every guest has a story.<br /><em>Let them find theirs.</em></h2>
          <p>CatEye will index faces from event photos, then compare an opted-in guest selfie against that event only.</p>
        </div>
        <div className="cateye-hero-orbit" aria-hidden="true"><div /><div /><div /></div>
      </div>

      <div className="cateye-grid">
        <section className="panel cateye-setup-panel">
          <div className="panel-heading"><div><div className="eyebrow">SEARCH SCOPE</div><h2>Choose an event</h2></div><span className="panel-icon"><Images size={17} /></span></div>
          <label className="field-label" htmlFor="cateye-event">Event gallery</label>
          <div className="select-wrap">
            <select id="cateye-event" value={selectedEvent} onChange={(event) => setSelectedEvent(event.target.value)}>
              {events.length === 0 && <option value="">No events created</option>}
              {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
            </select>
            <ChevronDown size={16} />
          </div>
          <div className="search-scope-card">
            <div className="scope-stat"><span>Event</span><strong>{selected?.name ?? 'Not selected'}</strong></div>
            <div className="scope-stat"><span>Indexed photos</span><strong>{selected?.photos ?? 0}</strong></div>
            <div className="scope-stat"><span>Search boundary</span><strong>This event only</strong></div>
          </div>
          <div className="engine-warning"><CircleAlert size={16} /><span>Recognition model is not installed. Search will stay disabled until embeddings and event-isolated matching are configured.</span></div>
          <button className="button-disabled full-width" disabled><ScanFace size={16} /> Guest selfie search not available yet</button>
        </section>

        <section className="panel cateye-flow-panel">
          <div className="eyebrow">HOW CAT EYE WILL WORK</div>
          <h2>From capture to discovery.</h2>
          <div className="ai-flow">
            <FlowStep number="01" icon={Images} title="Index event photos" description="Detect faces and create face embeddings." />
            <FlowStep number="02" icon={ShieldCheck} title="Guest opts in" description="Explain the search and ask for consent." />
            <FlowStep number="03" icon={ScanFace} title="Find possible matches" description="Compare the selfie only inside this event." />
            <FlowStep number="04" icon={Sparkles} title="View their moments" description="Return authorized gallery photos." />
          </div>
        </section>
      </div>

      <div className="privacy-strip"><ShieldCheck size={18} /><div><strong>Privacy is part of the feature.</strong><span>Selfie consent, event-level isolation, opt-out and deletion are required before CatEye goes live.</span></div></div>
    </>
  );
}

function FlowStep({ number, icon: Icon, title, description }: { number: string; icon: typeof ScanFace; title: string; description: string }) {
  return (
    <div className="flow-step">
      <span className="flow-number">{number}</span>
      <span className="flow-icon"><Icon size={18} /></span>
      <div><strong>{title}</strong><p>{description}</p></div>
    </div>
  );
}

function GalleriesPage() {
  return (
    <>
      <PageIntro eyebrow="PRIVATE PHOTO DELIVERY" title="Smart galleries." description="A calm, beautiful place for every client to view, select and receive their photographs." />
      <div className="empty-feature-panel">
        <div className="empty-feature-icon"><Images size={29} /></div>
        <div className="eyebrow">GALLERY ENGINE</div>
        <h2>Your event photos will live here.</h2>
        <p>Galleries will connect to private Google Drive media references, event-level permissions and optimized previews. No original files are exposed through public Drive folders.</p>
        <div className="upcoming-feature-list"><span><Check size={14} /> Private links and QR access</span><span><Check size={14} /> Photo favourites and selection</span><span><Check size={14} /> Authorized downloads</span><span><Check size={14} /> Video delivery</span></div>
        <span className="status-badge status-neutral"><span className="status-dot" /> Gallery service not connected</span>
      </div>
    </>
  );
}

function SettingsPage() {
  return (
    <>
      <PageIntro eyebrow="WORKSPACE CONFIGURATION" title="Settings." description="Connect the services FRAMVIX Lens needs. Keep every credential secure and under your control." />
      <div className="settings-grid">
        <IntegrationCard icon={HardDrive} title="Google Drive" description="Primary storage for original photos, RAW files, videos and event folders." status="Not connected" />
        <IntegrationCard icon={Cloud} title="Application backend" description="Authentication, event metadata, media references and secure access policies." status="Not configured" />
        <IntegrationCard icon={ScanFace} title="CatEye AI worker" description="Local face detection, recognition embeddings and event-scoped search." status="Not installed" />
        <IntegrationCard icon={Smartphone} title="Live Connect receiver" description="Android companion, Wi-Fi/FTP receiver and USB/OTG import." status="Not installed" />
      </div>
    </>
  );
}

function IntegrationCard({ icon: Icon, title, description, status }: { icon: typeof Cloud; title: string; description: string; status: string }) {
  return (
    <div className="panel integration-card">
      <span className="integration-icon"><Icon size={20} /></span>
      <div className="integration-copy"><strong>{title}</strong><p>{description}</p></div>
      <span className="status-badge status-neutral"><span className="status-dot" /> {status}</span>
    </div>
  );
}

function EmptyState({ icon: Icon, title, description, action }: { icon: typeof Camera; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon"><Icon size={23} /></span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}

function NewEventDialog({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (event: Omit<LensEvent, 'id' | 'photos' | 'status'>) => void;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState('Wedding');
  const [date, setDate] = useState('2026-12-30');
  const [venue, setVenue] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !date) return;
    onSubmit({ name: name.trim(), type, date, venue: venue.trim() });
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="event-dialog" role="dialog" aria-modal="true" aria-labelledby="new-event-title">
        <div className="dialog-head">
          <div><div className="eyebrow">NEW WORKSPACE EVENT</div><h2 id="new-event-title">Create an event</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="event-name">Event name</label>
          <input id="event-name" className="form-control" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. The Wedding Celebration" required autoFocus />
          <div className="form-two-col">
            <div><label className="field-label" htmlFor="event-type">Event type</label><select id="event-type" className="form-control" value={type} onChange={(event) => setType(event.target.value)}><option>Wedding</option><option>Engagement</option><option>Mehendi</option><option>Haldi</option><option>Reception</option><option>Other</option></select></div>
            <div><label className="field-label" htmlFor="event-date">Event date</label><input id="event-date" type="date" className="form-control" value={date} onChange={(event) => setDate(event.target.value)} required /></div>
          </div>
          <label className="field-label" htmlFor="event-venue">Venue / city <span>Optional</span></label>
          <input id="event-venue" className="form-control" value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="e.g. Patna, Bihar" />
          <div className="dialog-note"><CircleAlert size={14} /> This first milestone stores events in the local preview only. Database sync will be added later.</div>
          <div className="dialog-actions"><button type="button" className="button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button-primary"><Plus size={16} /> Create event</button></div>
        </form>
      </section>
    </div>
  );
}

function NotFoundPage() {
  const navigate = useNavigate();
  return <EmptyState icon={Search} title="This page is not here" description="Return to your FRAMVIX Lens workspace." action={<button className="button-primary" onClick={() => navigate('/')}>Go to overview</button>} />;
}

export default App;
