/**
 * Dutch strong and irregular past participles ending in -n: a closed class, so
 * a list beats a prefix guess (which read infinitives such as "bewaren" as
 * participles). Base forms only; separable compounds are derived ("aan" +
 * "gevallen"). "geweest" is not here: it is never part of a passive.
 */
const BASE = `
  gebakken gebannen gebarsten gebeten gebeden geblazen gebleken gebleven geboden gebogen gebonden geborgen
  geboren gebraden gebroken gebrouwen gedaan gedolven gedongen gedoken gedragen gedreven gedrongen
  gedronken gedropen gedwongen gefloten gegaan gegeten gegeven gegleden geglommen gegolden gegoten gegraven
  gegrepen gehangen gehesen geheven geholpen gehouden gehouwen gekeken geklonken geklommen geknepen
  gekomen gekorven gekozen gekregen gekrompen gekropen gekweten geladen gelaten gelegen geleden geleken
  gelezen gelogen geloken gelopen gemalen gemeden gemeten gemolken genomen genoten geplozen geprezen
  geraden gereden geregen gerezen geroepen geroken geschapen gescheiden geschenen geschonden geschonken
  geschoren geschoten geschoven geschreden geschreven geschrokken geslagen geslapen geslepen
  gesleten geslonken geslopen gesloten gesmeten gesmolten gesneden gesnoten gesnoven gesponnen gespoten
  gesproken gesprongen gestaan gestegen gestoken gestolen gestonken gestorven gestoten gestoven
  gestreden gestreken getogen getreden getroffen getrokken gevallen gevangen gevaren gevlochten gevlogen
  gevochten gevonden gevouwen gevraten gevroren gewassen geweken geweten geweven gewezen gewogen gewonden
  gewonnen geworden geworpen geworven gewreven gewroken gewrongen gezeten gezien gezogen gezongen
  gezonden gezonken gezonnen gezouten gezwegen gezwolgen gezwommen gezworen gezworven
  bedolven bedongen bedorven bedragen bedreven bedrogen begaan begeven begonnen begoten begraven begrepen
  behangen behouden bekeken beklommen bekomen bekropen beladen belezen belopen bemeten benomen beraden
  bereden beroepen beschenen beschoten beschreven beslagen beslopen besloten besmeten besneden bespoten
  besproken bestaan bestegen bestoken bestolen bestreden bestreken betreden betroffen betrokken bevallen
  bevangen bevaren bevochten bevolen bevonden bevroren bewezen bewogen bezeten bezien bezongen bezworen
  ontbeten ontbonden ontbroken ontdaan ontdoken ontgaan ontgonnen ontheven onthouden ontkomen
  ontladen ontlopen ontnomen ontraden ontsproten ontstaan ontstegen ontstoken
  ontvallen ontvangen ontvlogen ontvouwen ontweken ontworpen ontwrongen ontzien
  verbannen verbeten verbleven verbogen verbonden verborgen verboden verbroken verdragen verdreven
  verdrongen verdronken verdwenen vergaan vergeleken vergeten vergeven vergoten vergrepen verheven
  verhouden verkeken verkozen verkregen verlaten verlopen verloren vermeden vermeten vernomen verraden
  verreden verrezen verschenen verscholen verschoten verschoven verslagen versleten versmolten versproken
  verstaan verstoken verstoten vertrokken vervallen vervangen vervlogen verweten verweven
  verwezen verwonden verworpen verworven verzonden verzonken verzwegen
  herkozen herkregen hernomen herroepen herschapen herschreven herwonnen herzien
  erkozen ervaren voorzien voltrokken misdaan misgrepen misdragen
  onderbroken onderhouden ondergaan ondernomen onderschreven onderscheiden ondervonden
  onderworpen overdreven overgoten overladen overleden overlopen overreden overstegen overtreden
  overtroffen overvallen overwogen overwonnen omgeven omsloten omvangen doorbroken doorlopen
  doorstaan doorzien weerhouden weersproken weerstaan
`.trim().split(/\s+/);

// No entry may be a chain of other entries (voorbij = voor + bij): each repeat would then double the matching time.
const SEPARABLE = 'aan|achter|af|beet|bij|binnen|bloot|boven|buiten|dicht|dood|door|fijn|fout|gade|gelijk|goed|groot|heen|in|klaar|kwijt|langs|leeg|los|mede|mee|mis|na|neer|om|onder|op|open|over|plaats|recht|rond|samen|schoon|stil|teleur|terecht|terug|tegemoet|tegen|thuis|toe|tot|uit|vast|vol|voor|voort|vrij|waar|weer|weg';

export const SEPARABLE_PREFIX_RE = new RegExp(`^(?:${SEPARABLE})+`);

const STRONG_RE = new RegExp(`^(?:${SEPARABLE})*(?:${BASE.filter((w) => w.endsWith('n')).join('|')})$`);

/** True for a strong or irregular participle in -n, with or without separable prefixes. */
export const isStrongParticiple = (word: string): boolean => word.length <= 64 && STRONG_RE.test(word);

export const STRONG_PARTICIPLE_BASES: readonly string[] = BASE.filter((w) => w.endsWith('n'));
