/** Redigerbara frågeförslag som inte automatiskt skickas till AI. */
export const studyStarters = [
  {label:'Få en överblick',question:'Ge mig en kort överblick. Börja med vad ämnet handlar om, förklara de viktigaste begreppen med enkla ord och avsluta med tre saker att kunna.'},
  {label:'Förstå steg för steg',question:'Välj ett centralt begrepp och förklara det steg för steg med ett konkret exempel. Förklara nya fackord och symboler när de används. Avsluta med en kort kontrollfråga och invänta mitt svar.'},
  {label:'Öva en fråga i taget',question:'Hjälp mig öva med en fråga i taget. Börja med en grundläggande fråga och invänta mitt försök utan att visa facit. Ge därefter tydlig återkoppling, förklara eventuella misstag och anpassa nästa fråga efter mitt svar.'},
  {label:'Planera mitt plugg',question:'Hjälp mig prioritera vad jag ska studera. Fråga först när jag behöver vara klar och hur mycket tid jag kan lägga. Vänta på mitt svar innan du föreslår en realistisk plan med övning, repetition och självtest.'},
] as const

export function studyStarterQuestion(question:string,hasSources:boolean){ // Förslag på studiefrågor
  return `${hasSources?'Utgå från mina markerade kurskällor.':'Utgå från ämnet i vår senaste diskussion. Om inget ämne är känt, fråga först vad jag vill studera och invänta mitt svar.'} ${question} Skilj information från kursmaterialet från kompletterande kunskap. Ange källa och sida när uppgifter kommer från dokument; hitta inte på källhänvisningar.`
}
