// Settings, a page of its own in the new navigation (the gear in the top bar): language and appearance, notifications,
// the details and privacy, connected clubs, install, About and signing out (screens/Settings.tsx). The picture is on
// the Profile tab, with the person's stats and memberships.
import { SettingsSections } from "./Settings.tsx";

export default function SettingsPage() {
  return (
    <div className="screen stack">
      <SettingsSections photo={false} />
    </div>
  );
}
