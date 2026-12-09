import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { Modal } from './Modal'

// Hjälpen följer den aktuella sidan och beskriver de funktioner som finns där.
const guides: Record<string, { title: string; steps: string[] }> = {
  '/': {
    title: 'Översikt',
    steps: [
      'Lägg till en kurs för att samla ditt material.',
      'Öppna en kurs eller välj PDF-filer att ladda upp.',
      'Använd sökfältet för att hitta kurser och filer. På mobilen öppnar du navigationen med menyknappen.',
    ],
  },
  '/courses': {
    title: 'Mina kurser',
    steps: [
      'Välj Lägg till kurs och skriv kursens namn.',
      'Öppna kursen genom att trycka på dess namn.',
      'Kursens meny ger fler alternativ. Kontrollera alltid bekräftelsen innan du tar bort material.',
    ],
  },
  '/course': {
    title: 'Din kurs',
    steps: [
      'Under Material kan du lägga till PDF-filer och ordna dem i mappar.',
      'Under AI-chattar hittar du kursens sparade samtal.',
      'Börja chatta om materialet öppnar en ny chatt. Kontrollera vilka filer som är valda innan du fortsätter.',
    ],
  },
  '/ai-center': {
    title: 'AI Center',
    steps: [
      'Skapa en notebook, alltså en sparad AI-chatt, och ge den ett namn.',
      'Välj de PDF-källor du vill använda. Vänta tills indexeringen är klar.',
      'Skriv en fråga i chatten. Öppna källhänvisningarna för att kontrollera svaret i materialet.',
      'Studio hjälper dig att skapa till exempel sammanfattningar, quiz och studieplaner. På mobilen växlar du mellan Källor, Chatt och Studio.',
      'AI kan göra fel. Kontrollera viktiga uppgifter mot originalmaterialet.',
    ],
  },
  '/schedule': {
    title: 'Schema',
    steps: [
      'Välj Lägg till händelse för en tenta, inlämning eller annan viktig dag.',
      'Ange titel och datum. Du kan också koppla händelsen till en kurs.',
      'Händelserna visas i datumordning. Papperskorgen tar bort en händelse.',
    ],
  },
  '/progress': {
    title: 'Progression',
    steps: [
      'Här ser du studietid från dina sparade fokuspass.',
      'Starta Fokuspass, pausa vid behov och avsluta när du är klar. Välj kurs och spara tiden.',
      'Studietiden visar din aktivitet, inte ett betyg eller ett mått på dina kunskaper.',
    ],
  },
  '/settings': {
    title: 'Inställningar',
    steps: [
      'Välj avsnitt för profil, studierutin eller konto.',
      'Ändra dina uppgifter eller tider och använd avsnittets sparknapp.',
      'Kontrollera återkopplingen efter sparande. Vid molnlagring visar statusraden när ändringarna har sparats i molnet.',
    ],
  },
  '/mindmap': {
    title: 'Mindmap',
    steps: [
      'Här visas begrepp som har identifierats i kursmaterialet.',
      'Välj ett begrepp för att se mer information.',
      'Om inga begrepp hittades kan du gå tillbaka till kursen och öppna originalfilen.',
    ],
  },
}

export function PageHelp() { // Visar hjälp för aktuell sida
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  // Kurs- och mindmapadresser innehåller ett dynamiskt ID.
  const key = pathname.startsWith('/courses/') ? '/course' : pathname.startsWith('/mindmap/') ? '/mindmap' : pathname
  const guide = guides[key] ?? guides['/']

  // Portalen gör att dialogen inte klipps av AI-vyns verktygsfält.
  return <>
    <button type="button" className="page-help-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span aria-hidden="true">?</span> Hjälp &amp; info
    </button>
    {open && createPortal(<Modal title={`Hjälp: ${guide.title}`} subtitle="Så använder du den här sidan" onClose={() => setOpen(false)}>
      <ol className="page-help-steps">{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <p className="page-help-note">Tips: Fokuspass håller reda på tiden medan du studerar. Avsluta och spara passet för att se det under Progression.</p>
      <div className="modal-actions"><button type="button" className="primary" onClick={() => setOpen(false)}>Jag förstår</button></div>
    </Modal>, document.body)}
  </>
}
