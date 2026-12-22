//! Turns the words of a prompt into terms that can be found in source code.
//!
//! Code is mostly written in English, so a Polish prompt needs two extra steps: known
//! programming words get their English names ("przycisk" -> "button"), and loanwords lose
//! their Polish ending ("popupie" -> "popup"). The project's own glossary from the Start
//! Prompt comes first. Everything here is local and works on strings only.

use std::collections::HashSet;

/// Polish words that say nothing about the code. Stored without diacritics.
const POLISH_STOP_WORDS: &[&str] = &[
    "aby", "albo", "ale", "bardzo", "bedzie", "bez", "byc", "czy", "dla", "dobrze", "dodaj",
    "dziala", "dzialac", "wielu", "zmiana", "zmianie", "zmiany",
    "gdy", "gdzie", "jak", "jako", "jest", "jeszcze", "kiedy", "ktora", "ktore", "ktory",
    "lepiej", "lub", "mam", "masz", "miec", "mozna", "moze", "nad", "napisz", "napraw", "nie",
    "oraz", "pod", "popraw", "prosze", "przez", "przy", "sie", "sprawdz", "stworz", "sa", "tak",
    "takze", "tam", "tego", "tej", "teraz", "trzeba", "tutaj", "tylko", "tym", "usun", "wiec",
    "wszystko", "zawsze", "zeby", "zmien", "zly", "zle", "zrob",
];

/// Stems (without diacritics) of Polish programming words and their English names.
/// A stem that ends with `$` matches the whole word only ("blad" but not "blade").
const POLISH_TERMS: &[(&str, &[&str])] = &[
    ("aktualiz", &["update"]),
    ("animac", &["animation"]),
    ("bezpiecz", &["security"]),
    ("blad$", &["error"]),
    ("bled", &["error"]),
    ("ciemn", &["dark"]),
    ("czcionk", &["font"]),
    ("dostawc", &["provider"]),
    ("dzwiek", &["sound", "audio"]),
    ("edyc", &["edit"]),
    ("edytow", &["edit"]),
    ("filtr", &["filter"]),
    ("formularz", &["form"]),
    ("hasl", &["password"]),
    ("historia", &["history"]),
    ("historie", &["history"]),
    ("historii", &["history"]),
    ("ikon", &["icon"]),
    ("instal", &["install"]),
    ("jasn", &["light"]),
    ("jezyk", &["language", "locale"]),
    ("kalendarz", &["calendar"]),
    ("katalog", &["directory", "folder"]),
    ("klawisz", &["key", "shortcut"]),
    ("klucz", &["key"]),
    ("kolor", &["color"]),
    ("komponent", &["component"]),
    ("konfigurac", &["config"]),
    ("kopiow", &["copy"]),
    ("koszyk", &["cart"]),
    ("ladowa", &["loading"]),
    ("logowan", &["login", "auth"]),
    ("maskotk", &["mascot"]),
    ("maskow", &["mask", "redact"]),
    ("motyw", &["theme"]),
    ("nawigac", &["navigation"]),
    ("obraz", &["image"]),
    ("odpowied", &["response"]),
    ("okien", &["window"]),
    ("okn", &["window"]),
    ("opoznien", &["latency", "delay"]),
    ("pamiec", &["memory", "cache"]),
    ("pask", &["bar"]),
    ("pasek", &["bar"]),
    ("platnos", &["payment"]),
    ("plik", &["file"]),
    ("pobier", &["fetch", "download"]),
    ("polaczen", &["connection"]),
    ("powiadom", &["notification"]),
    ("produkt", &["product"]),
    ("projekt", &["project"]),
    ("prywatn", &["privacy"]),
    ("przewij", &["scroll"]),
    ("przycisk", &["button"]),
    ("przywrac", &["restore"]),
    ("rozmiar", &["size"]),
    ("schow", &["clipboard"]),
    ("sciezk", &["path"]),
    ("serwer", &["server"]),
    ("siec", &["network"]),
    ("skopiuj", &["copy"]),
    ("skrot", &["shortcut", "hotkey"]),
    ("sortow", &["sort"]),
    ("srodowisk", &["environment"]),
    ("statystyk", &["stats"]),
    ("strona", &["page"]),
    ("strone", &["page"]),
    ("stroni", &["page"]),
    ("strony", &["page"]),
    ("szuka", &["search"]),
    ("tabel", &["table"]),
    ("tlumacz", &["translation", "i18n"]),
    ("uprawnien", &["permission"]),
    ("ustawie", &["settings"]),
    ("usuwa", &["delete", "remove"]),
    ("uzytkown", &["user"]),
    ("walidac", &["validation"]),
    ("wczyt", &["load"]),
    ("wersj", &["version"]),
    ("wiadomos", &["message"]),
    ("widok", &["view"]),
    ("wklej", &["paste"]),
    ("wyczysc", &["clear"]),
    ("wybier", &["select"]),
    ("wybor", &["select"]),
    ("wydajnos", &["performance"]),
    ("wyglad", &["appearance", "theme"]),
    ("wyjat", &["exception"]),
    ("wylogow", &["logout"]),
    ("wysla", &["send"]),
    ("wysyl", &["send"]),
    ("wysokos", &["height"]),
    ("wyswietl", &["display", "render"]),
    ("wyszuk", &["search"]),
    ("szerokos", &["width"]),
    ("zakladk", &["tab"]),
    ("zalogow", &["login", "auth"]),
    ("zamowien", &["order"]),
    ("zapis", &["save"]),
    ("zapytan", &["query", "request"]),
    ("zasobnik", &["tray"]),
    ("zaznacz", &["selection"]),
    ("zdjec", &["image", "photo"]),
];

/// Endings of declined nouns, longest first, without diacritics.
const POLISH_ENDINGS: &[&str] = &[
    "ach", "ami", "owi", "iem", "ow", "om", "em", "ie", "a", "e", "i", "u", "y",
];
/// A shorter stem would match half of the repository.
const MIN_STEM_CHARS: usize = 4;

/// Lowercases and replaces Polish letters, so "Błędów" and "bledow" are the same word.
pub fn fold(word: &str) -> String {
    word.to_lowercase()
        .chars()
        .map(|c| match c {
            'ą' => 'a',
            'ć' => 'c',
            'ę' => 'e',
            'ł' => 'l',
            'ń' => 'n',
            'ó' => 'o',
            'ś' => 's',
            'ź' | 'ż' => 'z',
            other => other,
        })
        .collect()
}

pub fn is_polish_stop_word(word: &str) -> bool {
    POLISH_STOP_WORDS.contains(&fold(word).as_str())
}

fn english_names(folded: &str) -> Option<&'static [&'static str]> {
    POLISH_TERMS
        .iter()
        .find(|(stem, _)| match stem.strip_suffix('$') {
            Some(whole) => folded == whole,
            None => folded.starts_with(stem),
        })
        .map(|(_, names)| *names)
}

/// A Polish letter or a typical Polish word is enough; people often skip diacritics.
fn looks_polish(prompt: &str) -> bool {
    prompt.to_lowercase().contains(['ą', 'ć', 'ę', 'ł', 'ń', 'ś', 'ź', 'ż'])
        || prompt.split(|c: char| !c.is_alphanumeric()).any(|word| {
            let folded = fold(word);
            // "install" also starts with a Polish stem, so it proves nothing.
            is_polish_stop_word(word)
                || english_names(&folded).is_some_and(|names| !names.contains(&folded.as_str()))
        })
}

fn strip_polish_ending(folded: &str) -> Option<&str> {
    POLISH_ENDINGS.iter().find_map(|ending| {
        folded
            .strip_suffix(ending)
            .filter(|stem| stem.chars().count() >= MIN_STEM_CHARS)
    })
}

/// Reads `term -> name` lines (also `→` and `=`) from the glossary block of a Start Prompt.
fn parse_glossary(start_prompt: &str) -> Vec<(String, Vec<String>)> {
    let Some((_, rest)) = start_prompt.split_once("EXORD:PROTECTED:GLOSSARY:START") else {
        return Vec::new();
    };
    let block = rest
        .split_once("EXORD:PROTECTED:GLOSSARY:END")
        .map_or(rest, |(block, _)| block);

    block
        .lines()
        .filter_map(|line| {
            let (term, name) = ["->", "→", "="]
                .iter()
                .find_map(|separator| line.split_once(separator))?;
            let term = fold(term.trim_matches(|c: char| !c.is_alphanumeric()));
            let names: Vec<String> = name
                .split(|c: char| !(c.is_alphanumeric() || c == '_'))
                .filter(|word| word.chars().count() >= 3)
                .map(str::to_string)
                .collect();
            (term.chars().count() >= 3 && !names.is_empty()).then_some((term, names))
        })
        .collect()
}

fn glossary_matches(term: &str, folded_prompt: &str, folded_words: &[String]) -> bool {
    if term.contains(' ') {
        return folded_prompt.contains(term);
    }
    let stem = strip_polish_ending(term).unwrap_or(term);
    folded_words.iter().any(|word| word.starts_with(stem))
}

/// Terms to look for in the repository: the prompt's keywords, with Polish words replaced
/// by their English names, plus the names from the project's glossary.
pub fn search_terms(prompt: &str, keywords: &[String], start_prompt: &str) -> Vec<String> {
    let mut terms: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut push = |term: &str| {
        if seen.insert(term.to_lowercase()) {
            terms.push(term.to_string());
        }
    };

    let folded_prompt = fold(prompt);
    let folded_words: Vec<String> = keywords.iter().map(|k| fold(k)).collect();
    for (term, names) in parse_glossary(start_prompt) {
        if glossary_matches(&term, &folded_prompt, &folded_words) {
            names.iter().for_each(|name| push(name));
        }
    }

    let polish = looks_polish(prompt);
    for (keyword, folded) in keywords.iter().zip(&folded_words) {
        // Paths and identifiers are already in the language of the code.
        if !polish || !keyword.chars().all(char::is_alphabetic) || is_identifier(keyword) {
            push(keyword);
            continue;
        }
        match english_names(folded) {
            Some(names) => names.iter().for_each(|name| push(name)),
            None => {
                push(keyword);
                if let Some(stem) = strip_polish_ending(folded) {
                    push(stem);
                }
            }
        }
    }
    terms
}

/// camelCase or PascalCase with more than one part.
fn is_identifier(word: &str) -> bool {
    word.chars().skip(1).any(char::is_uppercase) && word.chars().any(char::is_lowercase)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::retriever::extract_prompt_keywords;

    fn terms(prompt: &str, start_prompt: &str) -> Vec<String> {
        search_terms(prompt, &extract_prompt_keywords(prompt), start_prompt)
    }

    #[test]
    fn test_polish_words_become_english_code_terms() {
        let found = terms("napraw wyświetlanie błędów w popupie gdy klucz jest zły", "");
        for expected in ["display", "error", "popup", "key"] {
            assert!(found.iter().any(|t| t == expected), "{expected} in {found:?}");
        }
        for noise in ["wietlanie", "napraw", "gdy", "jest", "zły"] {
            assert!(!found.iter().any(|t| t == noise), "{noise} in {found:?}");
        }
    }

    #[test]
    fn test_polish_without_diacritics_works_the_same() {
        assert_eq!(
            terms("zmien wyglad przyciskow w ustawieniach", ""),
            terms("zmień wygląd przycisków w ustawieniach", "")
        );
    }

    #[test]
    fn test_polish_is_recognized_by_its_programming_words() {
        assert_eq!(terms("przywracanie schowka", ""), vec!["restore", "clipboard"]);
    }

    #[test]
    fn test_english_prompts_are_not_changed() {
        for prompt in [
            "make the clipboard restore faster after paste in ProviderClient",
            "install strong types for the historical blade template",
        ] {
            assert_eq!(terms(prompt, ""), extract_prompt_keywords(prompt));
        }
    }

    #[test]
    fn test_identifiers_and_paths_survive_in_polish_prompts() {
        let found = terms("napraw parseErrorCode w src/views/PopupView.tsx", "");
        assert!(found.contains(&"parseErrorCode".to_string()));
        assert!(found.contains(&"src/views/PopupView.tsx".to_string()));
    }

    #[test]
    fn test_project_glossary_is_used_and_limited_to_its_block() {
        let start_prompt = "- faktura -> Wrong\n\
            <!-- EXORD:PROTECTED:GLOSSARY:START -->\n\
            - Pomysł -> IdeaCard\n- karta klienta = CustomerProfile\n\
            <!-- EXORD:PROTECTED:GLOSSARY:END -->";
        let found = terms("dodaj sortowanie pomysłów i karta klienta oraz faktura", start_prompt);
        assert!(found.contains(&"IdeaCard".to_string()));
        assert!(found.contains(&"CustomerProfile".to_string()));
        assert!(!found.contains(&"Wrong".to_string()));
    }
}
