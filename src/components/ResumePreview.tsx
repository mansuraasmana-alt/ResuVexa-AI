import React from 'react';
import { Mail, Phone, MapPin, Linkedin, Github, Globe } from 'lucide-react';
import { ResumeRecord, ResumeSectionKey } from '../types';
import {
  RESUME_FONTS,
  RESUME_TEMPLATES,
  SECTION_LABELS,
} from '../data/templates';

interface ResumePreviewProps {
  resume: ResumeRecord;
  scale?: number;
  id?: string;
}

const SIDEBAR_SECTIONS = new Set<ResumeSectionKey>([
  'technicalSkills',
  'softSkills',
  'education',
  'certifications',
  'languages',
  'achievements',
]);

export const ResumePreview: React.FC<ResumePreviewProps> = ({ resume, scale = 1, id }) => {
  const { personal, sections, design, templateId } = resume;
  const template = RESUME_TEMPLATES.find((t) => t.id === templateId) || RESUME_TEMPLATES[0];
  const fontObj = RESUME_FONTS.find((f) => f.name === design.fontFamily);
  const fontFamily = fontObj ? fontObj.cssFamily : "'Plus Jakarta Sans', sans-serif";

  const hidden = new Set(sections.hiddenSections || []);
  const activeOrder = (sections.sectionOrder || []).filter((k) => !hidden.has(k));

  const dividerBorder =
    design.dividerStyle === 'none'
      ? 'none'
      : `1px ${design.dividerStyle === 'double' ? 'double' : design.dividerStyle} #CBD5E1`;

  const renderSectionHeading = (label: string) => {
    const baseStyle: React.CSSProperties = {
      fontSize: `${design.headingSize}pt`,
      color: design.sectionStyle === 'filled-bar' ? '#FFFFFF' : design.accentColor,
      fontWeight: 700,
      letterSpacing: '0.04em',
      textTransform: 'uppercase',
      marginBottom: '6px',
    };

    if (design.sectionStyle === 'filled-bar') {
      return (
        <div
          style={{
            ...baseStyle,
            backgroundColor: design.accentColor,
            padding: '3px 8px',
            borderRadius: '3px',
          }}
        >
          {label}
        </div>
      );
    }

    if (design.sectionStyle === 'boxed') {
      return (
        <div
          style={{
            ...baseStyle,
            border: `1px solid ${design.accentColor}`,
            padding: '3px 8px',
            borderRadius: '3px',
          }}
        >
          {label}
        </div>
      );
    }

    if (design.sectionStyle === 'dotted') {
      return (
        <div style={{ ...baseStyle, borderBottom: `1px dotted ${design.accentColor}`, paddingBottom: '3px' }}>
          {label}
        </div>
      );
    }

    if (design.sectionStyle === 'underline') {
      return (
        <div style={{ ...baseStyle, borderBottom: `1.5px solid ${design.accentColor}`, paddingBottom: '3px' }}>
          {label}
        </div>
      );
    }

    return <div style={baseStyle}>{label}</div>;
  };

  const renderSectionContent = (key: ResumeSectionKey) => {
    const bodyStyle: React.CSSProperties = {
      fontSize: `${design.bodySize}pt`,
      lineHeight: design.lineSpacing,
      fontWeight: Number(design.fontWeight),
      color: '#1E293B',
    };

    switch (key) {
      case 'summary':
        if (!sections.summary?.trim()) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.summary)}
            <p style={bodyStyle}>{sections.summary}</p>
          </section>
        );
      case 'objective':
        if (!sections.objective?.trim()) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.objective)}
            <p style={bodyStyle}>{sections.objective}</p>
          </section>
        );
      case 'experience':
      case 'internships':
      case 'volunteer': {
        const list = sections[key];
        if (!list?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS[key])}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {list.map((item) => (
                <div key={item.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                    <span style={{ fontWeight: 700, color: design.headingColor, fontSize: `${design.bodySize + 0.5}pt` }}>
                      {item.role}
                      {item.company ? ` · ${item.company}` : ''}
                    </span>
                    <span style={{ fontSize: `${Math.max(8, design.bodySize - 1)}pt`, color: '#64748B', whiteSpace: 'nowrap' }}>
                      {[item.startDate, item.current ? 'Present' : item.endDate].filter(Boolean).join(' – ')}
                    </span>
                  </div>
                  {item.location && (
                    <div style={{ fontSize: `${Math.max(8, design.bodySize - 1)}pt`, color: '#64748B', marginBottom: '2px' }}>
                      {item.location}
                    </div>
                  )}
                  <ul style={{ ...bodyStyle, margin: '3px 0 0 15px', padding: 0, listStyleType: 'disc' }}>
                    {item.bullets.filter(Boolean).map((b, i) => (
                      <li key={i} style={{ marginBottom: '2px' }}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      }
      case 'education':
        if (!sections.education?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.education)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {sections.education.map((edu) => (
                <div key={edu.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '6px' }}>
                    <span style={{ fontWeight: 700, color: design.headingColor, fontSize: `${design.bodySize + 0.3}pt` }}>
                      {edu.degree}{edu.field ? ` in ${edu.field}` : ''}
                    </span>
                    <span style={{ fontSize: `${Math.max(8, design.bodySize - 1)}pt`, color: '#64748B', whiteSpace: 'nowrap' }}>
                      {[edu.startDate, edu.endDate].filter(Boolean).join(' – ')}
                    </span>
                  </div>
                  <div style={{ ...bodyStyle, color: '#475569' }}>
                    {edu.institution}
                    {edu.grade ? ` · ${edu.grade}` : ''}
                    {edu.location ? ` · ${edu.location}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      case 'projects':
        if (!sections.projects?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.projects)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {sections.projects.map((proj) => (
                <div key={proj.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                    <span style={{ fontWeight: 700, color: design.headingColor, fontSize: `${design.bodySize + 0.5}pt` }}>
                      {proj.name}
                      {proj.role ? ` — ${proj.role}` : ''}
                    </span>
                    {proj.link && (
                      <span style={{ fontSize: `${Math.max(8, design.bodySize - 1.2)}pt`, color: design.accentColor }}>
                        {proj.link}
                      </span>
                    )}
                  </div>
                  {proj.technologies && (
                    <div style={{ fontSize: `${Math.max(8, design.bodySize - 0.8)}pt`, color: '#64748B', fontStyle: 'italic' }}>
                      {proj.technologies}
                    </div>
                  )}
                  {proj.description && <p style={{ ...bodyStyle, marginTop: '2px' }}>{proj.description}</p>}
                  {proj.bullets.filter(Boolean).length > 0 && (
                    <ul style={{ ...bodyStyle, margin: '3px 0 0 15px', padding: 0, listStyleType: 'disc' }}>
                      {proj.bullets.filter(Boolean).map((b, i) => (
                        <li key={i} style={{ marginBottom: '2px' }}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      case 'technicalSkills':
        if (!sections.technicalSkills?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.technicalSkills)}
            <div style={{ ...bodyStyle, display: 'flex', flexWrap: 'wrap', gap: '4px 10px' }}>
              {sections.technicalSkills.map((sk, idx) => (
                <span key={idx}>
                  {idx > 0 && design.layout === 'single-column' ? '· ' : ''}
                  {sk}
                </span>
              ))}
            </div>
          </section>
        );
      case 'softSkills':
        if (!sections.softSkills?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.softSkills)}
            <div style={bodyStyle}>{sections.softSkills.join(' · ')}</div>
          </section>
        );
      case 'certifications':
        if (!sections.certifications?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.certifications)}
            <ul style={{ ...bodyStyle, margin: '2px 0 0 14px', padding: 0, listStyleType: 'disc' }}>
              {sections.certifications.map((c) => (
                <li key={c.id}>
                  <strong>{c.name}</strong> — {c.issuer}
                  {c.date ? ` (${c.date})` : ''}
                </li>
              ))}
            </ul>
          </section>
        );
      case 'achievements':
        if (!sections.achievements?.filter(Boolean).length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.achievements)}
            <ul style={{ ...bodyStyle, margin: '2px 0 0 14px', padding: 0, listStyleType: 'disc' }}>
              {sections.achievements.filter(Boolean).map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </section>
        );
      case 'languages':
        if (!sections.languages?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.languages)}
            <div style={bodyStyle}>
              {sections.languages.map((l) => `${l.name} (${l.proficiency})`).join(' · ')}
            </div>
          </section>
        );
      case 'publications':
        if (!sections.publications?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.publications)}
            <ul style={{ ...bodyStyle, margin: '2px 0 0 14px', padding: 0, listStyleType: 'disc' }}>
              {sections.publications.map((pub) => (
                <li key={pub.id}>
                  <strong>{pub.title}</strong> — {pub.publisher} {pub.date ? `(${pub.date})` : ''}
                </li>
              ))}
            </ul>
          </section>
        );
      case 'references':
        if (!sections.references?.length) return null;
        return (
          <section key={key} style={{ marginBottom: `${design.sectionSpacing}px` }}>
            {renderSectionHeading(SECTION_LABELS.references)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', ...bodyStyle }}>
              {sections.references.map((r) => (
                <div key={r.id}>
                  <strong>{r.name}</strong> — {r.title}, {r.company}
                  {r.contact ? ` · ${r.contact}` : ''}
                </div>
              ))}
            </div>
          </section>
        );
      default:
        return null;
    }
  };

  const contactItems = [
    { val: personal.email, icon: Mail },
    { val: personal.phone, icon: Phone },
    { val: personal.location, icon: MapPin },
    { val: personal.linkedin, icon: Linkedin },
    { val: personal.github, icon: Github },
    { val: personal.portfolio, icon: Globe },
  ].filter((c) => Boolean(c.val?.trim()));

  const isBanner = template.headerStyle === 'banner';
  const isCentered = template.headerStyle === 'centered';

  const headerBlock = (
    <header
      style={{
        backgroundColor: isBanner ? design.headingColor : 'transparent',
        color: isBanner ? '#FFFFFF' : design.headingColor,
        padding: isBanner ? '16px 20px' : '0 0 12px 0',
        marginBottom: '14px',
        borderRadius: isBanner ? '6px' : 0,
        borderBottom: isBanner ? 'none' : dividerBorder,
        textAlign: isCentered ? 'center' : 'left',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: isCentered ? 'center' : 'space-between',
          gap: '14px',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '21pt',
              fontWeight: 700,
              lineHeight: 1.15,
              color: isBanner ? '#FFFFFF' : design.headingColor,
              margin: 0,
            }}
          >
            {personal.fullName || 'Your Full Name'}
          </h1>
          {personal.professionalTitle && (
            <div
              style={{
                fontSize: '11pt',
                fontWeight: 600,
                color: isBanner ? '#BFDBFE' : design.accentColor,
                marginTop: '3px',
              }}
            >
              {personal.professionalTitle}
            </div>
          )}
        </div>
        {personal.photoUrl && !isCentered && (
          <img
            src={personal.photoUrl}
            alt={personal.fullName || 'Profile'}
            referrerPolicy="no-referrer"
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '8px',
              objectFit: 'cover',
              border: `1.5px solid ${design.accentColor}`,
            }}
          />
        )}
      </div>

      {contactItems.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: isCentered ? 'center' : 'flex-start',
            gap: '6px 14px',
            marginTop: '8px',
            fontSize: `${Math.max(8, design.bodySize - 1)}pt`,
            color: isBanner ? '#E2E8F0' : '#475569',
          }}
        >
          {contactItems.map((c, idx) => {
            const Icon = c.icon;
            return (
              <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                {design.showIcons && <Icon size={11} style={{ color: isBanner ? '#93C5FD' : design.accentColor }} />}
                <span>{c.val}</span>
              </span>
            );
          })}
        </div>
      )}
    </header>
  );

  const sidebarKeys = activeOrder.filter((k) => SIDEBAR_SECTIONS.has(k));
  const mainKeys = activeOrder.filter((k) => !SIDEBAR_SECTIONS.has(k));

  return (
    <div
      style={{
        width: scale !== 1 ? `${210 * scale}mm` : '210mm',
        height: scale !== 1 ? `${297 * scale}mm` : 'auto',
        overflow: scale !== 1 ? 'hidden' : 'visible',
      }}
    >
      <div
        id={id}
        className="print-only-resume shadow-lg border border-slate-200"
        style={{
          width: '210mm',
          minHeight: '297mm',
          backgroundColor: design.backgroundColor || '#FFFFFF',
          padding: `${design.margins}mm`,
          fontFamily,
          boxSizing: 'border-box',
          transform: scale !== 1 ? `scale(${scale})` : undefined,
          transformOrigin: 'top left',
        }}
      >
        {headerBlock}

        {design.layout === 'two-column' ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: template.sidebarSide === 'right' ? '1.85fr 1fr' : '1fr 1.85fr',
              gap: '18px',
              alignItems: 'start',
            }}
          >
            {template.sidebarSide === 'right' ? (
              <>
                <div>{mainKeys.map((k) => renderSectionContent(k))}</div>
                <aside
                  style={{
                    backgroundColor: '#F8FAFC',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid #E2E8F0',
                  }}
                >
                  {sidebarKeys.map((k) => renderSectionContent(k))}
                </aside>
              </>
            ) : (
              <>
                <aside
                  style={{
                    backgroundColor: '#F8FAFC',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid #E2E8F0',
                  }}
                >
                  {sidebarKeys.map((k) => renderSectionContent(k))}
                </aside>
                <div>{mainKeys.map((k) => renderSectionContent(k))}</div>
              </>
            )}
          </div>
        ) : (
          <div>{activeOrder.map((k) => renderSectionContent(k))}</div>
        )}
      </div>
    </div>
  );
};
