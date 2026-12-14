import { Language } from '../utils/i18n';

interface Props {
  language: Language;
  onLanguageChange: (lang: Language) => void;
}

export default function LanguageToggle({ language, onLanguageChange }: Props) {
  return (
    <div className="language-toggle">
      <button
        onClick={() => onLanguageChange('en')}
        className={`lang-btn ${language === 'en' ? 'active' : ''}`}
      >
        EN
      </button>
      <button
        onClick={() => onLanguageChange('hi')}
        className={`lang-btn ${language === 'hi' ? 'active' : ''}`}
      >
        हिंदी
      </button>
    </div>
  );
}