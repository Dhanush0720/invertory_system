import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from '../i18n';
import { askInstall, isIOS, useCanInstall } from '../utils/install';
import { Icon, Modal } from './ui';

// Shown only where the app can be installed and is not already running as one.
export default function InstallButton({ className, size = 18, style }) {
  const { t } = useLang();
  const can = useCanInstall();
  const [help, setHelp] = useState(false);
  if (!can && !help) return null;
  const steps = (isIOS ? ['ios1', 'ios2', 'ios3'] : ['and1', 'and2', 'and3']).map((k) => t(`install.${k}`));
  const icons = isIOS ? ['upload', 'plus', 'check'] : ['menu', 'download', 'check'];
  return (
    <>
      <button type="button" className={className} style={style} onClick={async () => { if (!(await askInstall())) setHelp(true); }}>
        <Icon name="download" size={size} />{t('install.btn')}
      </button>
      {help && createPortal(
        <Modal title={t('install.btn')} onClose={() => setHelp(false)} width={420}>
          <ol className="install-steps">{steps.map((s, i) => <li key={s}><span aria-hidden><Icon name={icons[i]} size={24} /></span><b>{i + 1}.</b> {s}</li>)}</ol>
        </Modal>, document.body)}
    </>
  );
}
