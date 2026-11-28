// Foulée app shell: loads the engine and renders the Lecteur screen from src/ui/.
import { useEngine } from './ui/hooks';
import { Lecteur } from './ui/Lecteur';
import './ui/foulee.css';

export default function App() {
  const { engine, error } = useEngine();
  if (error) {
    return (
      <div className="fl">
        <p>Impossible de charger la musique : {error}</p>
      </div>
    );
  }
  return <Lecteur engine={engine} />;
}
