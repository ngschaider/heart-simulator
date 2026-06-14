import './App.css';
import { useRef } from 'react';
import { HeartView } from './components/heart-view/HeartView';
import { SliceView } from './components/slice-view/SliceView';
import { ECGDisplay } from './components/ecg-display/ECGDisplay';
import { ControlPanel } from './components/control-panel/ControlPanel';
import { STRINGS } from './constants/strings';

function App() {
  const sliceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  return (
    <div style={styles.root}>
      <header style={styles.header}>
        <h1 style={styles.title}>{STRINGS.appTitle}</h1>
      </header>
      <div style={styles.main}>
        <aside style={styles.sidebar}>
          <ControlPanel />
        </aside>
        <div style={styles.visualization}>
          <div style={styles.dualView}>
            <HeartView sliceCanvasRef={sliceCanvasRef} />
            <SliceView sliceCanvasRef={sliceCanvasRef} />
          </div>
          <ECGDisplay />
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: '#0a0a1a',
    color: '#fff',
    margin: 0,
  },
  header: {
    padding: '8px 16px',
    background: '#1a1a2e',
    borderBottom: '1px solid #333',
  },
  title: {
    margin: 0,
    fontSize: '1.2rem',
    fontWeight: 600,
  },
  main: {
    display: 'flex',
    flex: 1,
    overflow: 'hidden',
  },
  sidebar: {
    width: '280px',
    background: '#1a1a2e',
    borderRight: '1px solid #333',
    overflowY: 'auto',
  },
  visualization: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  dualView: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
};

export default App;
