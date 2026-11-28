"""Style tags (genre / era / moods) for every catalog track (Revision 3).

genre: 'rap-us' | 'rnb' | 'pop' | 'electro' | 'rock'
era:   '90s' | '2000s' | '2010s' | '2020s'
moods: subset of 'motivation' | 'energie' | 'detente' | 'focus' | 'fun'

STYLE_SEEDS are fetched by fetch_styles.py (exact artist + title search on Deezer).
EXISTING_TAGS tag the 22 US-rap tracks already in the catalog (keyed by Deezer id).
"""

# (artist, title, genre, era, moods)
STYLE_SEEDS = [
    # --- R&B
    ("Rihanna", "Umbrella", "rnb", "2000s", ["fun", "energie"]),
    ("Alicia Keys", "No One", "rnb", "2000s", ["motivation"]),
    ("Ne-Yo", "So Sick", "rnb", "2000s", ["detente"]),
    ("Ashanti", "Foolish", "rnb", "2000s", ["detente"]),
    ("Mario", "Let Me Love You", "rnb", "2000s", ["detente"]),
    ("Mary J. Blige", "Family Affair", "rnb", "2000s", ["fun", "energie"]),
    ("Aaliyah", "Try Again", "rnb", "2000s", ["fun"]),
    ("Nelly", "Dilemma", "rnb", "2000s", ["detente", "fun"]),
    ("Destiny's Child", "Say My Name", "rnb", "2000s", ["fun"]),
    ("Destiny's Child", "Survivor", "rnb", "2000s", ["motivation"]),
    ("Beyoncé", "Crazy In Love", "rnb", "2000s", ["energie", "fun"]),
    ("Usher", "Burn", "rnb", "2000s", ["detente"]),
    ("Usher", "U Remind Me", "rnb", "2000s", ["detente"]),
    ("TLC", "No Scrubs", "rnb", "90s", ["fun"]),
    ("TLC", "Waterfalls", "rnb", "90s", ["detente"]),
    ("Akon", "Lonely", "rnb", "2000s", ["fun"]),
    ("Chris Brown", "With You", "rnb", "2000s", ["detente"]),
    ("SZA", "Kill Bill", "rnb", "2020s", ["detente", "focus"]),
    ("The Weeknd", "Blinding Lights", "pop", "2020s", ["energie", "motivation"]),
    ("The Weeknd", "Starboy", "rnb", "2010s", ["focus", "energie"]),
    ("Mariah Carey", "All I Want for Christmas Is You", "pop", "90s", ["fun"]),
    ("Mariah Carey", "We Belong Together", "rnb", "2000s", ["detente"]),
    # --- pop (2000s hits + recent)
    ("Britney Spears", "Toxic", "pop", "2000s", ["energie", "fun"]),
    ("The Black Eyed Peas", "I Gotta Feeling", "pop", "2000s", ["fun", "energie"]),
    ("The Black Eyed Peas", "Pump It", "pop", "2000s", ["energie", "motivation"]),
    ("Kelly Clarkson", "Since U Been Gone", "pop", "2000s", ["energie"]),
    ("Avril Lavigne", "Girlfriend", "pop", "2000s", ["fun", "energie"]),
    ("Katy Perry", "Hot N Cold", "pop", "2000s", ["fun"]),
    ("Flo Rida", "Low", "pop", "2000s", ["fun", "energie"]),
    ("Kesha", "TiK ToK", "pop", "2000s", ["fun"]),
    ("Shakira", "Hips Don't Lie", "pop", "2000s", ["fun"]),
    ("Taylor Swift", "Shake It Off", "pop", "2010s", ["fun"]),
    ("Harry Styles", "As It Was", "pop", "2020s", ["focus"]),
    ("Ed Sheeran", "Shape of You", "pop", "2010s", ["fun"]),
    ("Dua Lipa", "Don't Start Now", "pop", "2020s", ["energie", "fun"]),
    ("Pharrell Williams", "Happy", "pop", "2010s", ["fun"]),
    # --- electro
    ("Daft Punk", "One More Time", "electro", "2000s", ["fun", "energie"]),
    ("Daft Punk", "Harder, Better, Faster, Stronger", "electro", "2000s", ["motivation", "focus"]),
    ("Avicii", "Levels", "electro", "2010s", ["energie"]),
    ("Avicii", "Wake Me Up", "electro", "2010s", ["motivation"]),
    ("David Guetta", "Titanium", "electro", "2010s", ["motivation"]),
    ("Calvin Harris", "Summer", "electro", "2010s", ["fun"]),
    # --- rock
    ("Queen", "Don't Stop Me Now", "rock", "90s", ["motivation", "fun"]),
    ("The Killers", "Mr. Brightside", "rock", "2000s", ["energie"]),
    ("The White Stripes", "Seven Nation Army", "rock", "2000s", ["motivation", "focus"]),
    ("Imagine Dragons", "Believer", "rock", "2010s", ["motivation", "energie"]),
    ("AC/DC", "Thunderstruck", "rock", "90s", ["energie", "motivation"]),
    # --- calm (récup / gym rest)
    ("Billie Eilish", "ocean eyes", "pop", "2010s", ["detente"]),
    ("Khalid", "Location", "rnb", "2010s", ["detente"]),
    ("H.E.R.", "Best Part", "rnb", "2010s", ["detente"]),
    ("Norah Jones", "Don't Know Why", "pop", "2000s", ["detente", "focus"]),
    ("Frank Ocean", "Thinkin Bout You", "rnb", "2010s", ["detente", "focus"]),
    ("Daniel Caesar", "Get You", "rnb", "2010s", ["detente"]),
    ("Jack Johnson", "Banana Pancakes", "pop", "2000s", ["detente"]),
    ("Coldplay", "Yellow", "rock", "2000s", ["detente", "focus"]),
    ("Sade", "No Ordinary Love", "rnb", "90s", ["detente"]),
]

# The 22 US-rap tracks from Revision 2, keyed by Deezer id.
EXISTING_TAGS = {
    4295078752: ("rap-us", "2020s", ["energie", "fun"]),          # Drake - NOKIA
    132201196: ("rap-us", "2010s", ["energie", "focus"]),         # Travis Scott - goosebumps
    124603286: ("rap-us", "2010s", ["detente", "fun"]),           # Drake - Hotline Bling
    67929157: ("rap-us", "2010s", ["detente", "focus"]),          # Kendrick Lamar - Money Trees
    884266: ("rap-us", "2000s", ["fun"]),                         # Lil Wayne - Lollipop
    350171311: ("rap-us", "2010s", ["motivation", "energie"]),    # Kendrick Lamar - HUMBLE.
    533609232: ("rap-us", "2010s", ["detente", "motivation"]),    # Drake - God's Plan
    144949268: ("rap-us", "2010s", ["energie"]),                  # Lil Uzi Vert - XO Tour Llif3
    1584416372: ("rap-us", "90s", ["focus", "detente"]),          # Coolio - Gangsta's Paradise
    88476275: ("rap-us", "90s", ["detente"]),                     # The Roots - You Got Me
    3616650: ("rap-us", "90s", ["fun", "detente"]),               # Biggie - Big Poppa
    1109739: ("rap-us", "2000s", ["detente"]),                    # Eminem - Mockingbird
    1109731: ("rap-us", "2000s", ["motivation", "focus"]),        # Eminem - Lose Yourself
    90533119: ("rap-us", "2000s", ["motivation"]),                # JAY Z - Empire State Of Mind
    869547: ("rap-us", "90s", ["focus"]),                         # Fugees - Ready or Not
    1141668: ("rap-us", "2000s", ["energie", "fun"]),             # 50 Cent - In Da Club
    87960517: ("rap-us", "90s", ["fun", "energie"]),              # 2Pac - California Love
    128743581: ("rap-us", "90s", ["motivation", "focus"]),        # Dr. Dre - Still D.R.E.
    3616651: ("rap-us", "90s", ["fun"]),                          # Biggie - Hypnotize
    2793753: ("rap-us", "90s", ["motivation"]),                   # Biggie - Juicy
    1047823: ("rap-us", "90s", ["focus", "energie"]),             # Outkast - ATLiens
    128743577: ("rap-us", "90s", ["focus"]),                      # Dr. Dre - The Watcher
}

# Style tracks that go into the catalog (Revision 3), by (artist, title) as in STYLE_SEEDS.
# Hand-picked from the analysed candidates for fame, clean beat grids and BPM coverage.
STYLE_PICKS = [
    # R&B
    ("Rihanna", "Umbrella"), ("Alicia Keys", "No One"), ("Mary J. Blige", "Family Affair"),
    ("TLC", "No Scrubs"), ("SZA", "Kill Bill"), ("The Weeknd", "Starboy"),
    ("Destiny's Child", "Survivor"), ("Mariah Carey", "We Belong Together"),
    # pop
    ("Britney Spears", "Toxic"), ("The Weeknd", "Blinding Lights"), ("Kelly Clarkson", "Since U Been Gone"),
    ("Kesha", "TiK ToK"), ("Taylor Swift", "Shake It Off"), ("Harry Styles", "As It Was"),
    ("Ed Sheeran", "Shape of You"), ("Dua Lipa", "Don't Start Now"),
    ("Mariah Carey", "All I Want for Christmas Is You"),  # the gym gag
    # electro
    ("Daft Punk", "One More Time"), ("Avicii", "Levels"), ("David Guetta", "Titanium"),
    # rock
    ("Queen", "Don't Stop Me Now"), ("The Killers", "Mr. Brightside"),
    ("The White Stripes", "Seven Nation Army"), ("Imagine Dragons", "Believer"),
    # calm (récup / gym rest)
    ("Norah Jones", "Don't Know Why"), ("Coldplay", "Yellow"), ("Sade", "No Ordinary Love"),
    ("Daniel Caesar", "Get You"),
]


def seed_tags(artist, title):
    """(genre, era, moods) of a STYLE_SEEDS entry, matched loosely on artist + title start."""
    import re

    def n(s):
        return re.sub(r"[^a-z0-9]", "", s.lower().replace("&", "and"))

    for a, t, g, e, m in STYLE_SEEDS:
        if n(a) in n(artist) and n(title).startswith(n(t)[: max(4, len(n(t)) - 2)]):
            return g, e, m
    return None
