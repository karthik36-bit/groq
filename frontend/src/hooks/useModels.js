import { useEffect, useState } from "react";
import { fetchModels } from "../api/chatApi";

const STORAGE_KEY = "groq-chat:model";

/** Loads the backend's allowed models once and remembers the user's pick. */
export function useModels() {
  const [models, setModels] = useState([]);
  const [model, setModelState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchModels()
      .then(({ models, default: def }) => {
        if (cancelled) return;
        setModels(models);
        // Fall back to the server default if the saved model is no longer allowed.
        setModelState((current) => (models.some((m) => m.id === current) ? current : def));
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const setModel = (id) => {
    setModelState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
  };

  return { models, model, setModel, loadError };
}
