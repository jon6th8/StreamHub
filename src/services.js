// Built-in catalog. `default: true` services are enabled on first run;
// everything else can be added from the Add Service screen.
// fg = text colour used on top of the brand colour.
module.exports = [
  { id: 'disney',      name: 'Disney+',          url: 'https://www.disneyplus.com/',            color: '#113CCF', fg: '#fff', letter: 'D+', default: true },
  { id: 'peacock',     name: 'Peacock',          url: 'https://www.peacocktv.com/',             color: '#1b1b1b', fg: '#fff', letter: 'P',  default: true },
  { id: 'paramount',   name: 'Paramount+',       url: 'https://www.paramountplus.com/',         color: '#0064FF', fg: '#fff', letter: 'P+', default: true },
  { id: 'prime',       name: 'Prime Video',      url: 'https://www.primevideo.com/',            color: '#00A8E1', fg: '#04141c', letter: 'pv', default: true },
  { id: 'netflix',     name: 'Netflix',          url: 'https://www.netflix.com/',               color: '#E50914', fg: '#fff', letter: 'N',  default: true },
  { id: 'crunchyroll', name: 'Crunchyroll',      url: 'https://www.crunchyroll.com/',           color: '#F47521', fg: '#1a0b00', letter: 'CR', iconFile: 'assets/crunchyroll.png', default: true },
  { id: 'hbomax',      name: 'HBO Max',          url: 'https://www.hbomax.com/',                color: '#5822B4', fg: '#fff', letter: 'HBO' },
  { id: 'hulu',        name: 'Hulu',             url: 'https://www.hulu.com/',                  color: '#1CE783', fg: '#04170d', letter: 'hu' },
  { id: 'espn',        name: 'ESPN',             url: 'https://www.espn.com/watch/',            color: '#D00000', fg: '#fff', letter: 'E' },
  { id: 'foxone',      name: 'Fox One',          url: 'https://www.fox.com/',                   color: '#003a8c', fg: '#fff', letter: 'F1' },
  { id: 'tubi',        name: 'Tubi',             url: 'https://tubitv.com/',                    color: '#6A1FD0', fg: '#fff', letter: 'T' },
  { id: 'appletv',     name: 'Apple TV',         url: 'https://tv.apple.com/',                  color: '#2a2a2e', fg: '#fff', letter: 'tv' },
  { id: 'youtube',     name: 'YouTube',          url: 'https://www.youtube.com/',               color: '#CC0000', fg: '#fff', letter: 'YT', default: true },
  { id: 'youtubetv',   name: 'YouTube TV',       url: 'https://tv.youtube.com/',                color: '#8a1a1a', fg: '#fff', letter: 'TV' },
  { id: 'pluto',       name: 'Pluto TV',         url: 'https://pluto.tv/',                      color: '#2b2b6e', fg: '#ffe14d', letter: 'Pl' },
  { id: 'plex',        name: 'Plex',             url: 'https://app.plex.tv/',                   color: '#E5A00D', fg: '#171200', letter: 'Px' },
  { id: 'roku',        name: 'The Roku Channel', url: 'https://therokuchannel.roku.com/',       color: '#662D91', fg: '#fff', letter: 'R' },
  { id: 'starz',       name: 'Starz',            url: 'https://www.starz.com/',                 color: '#101010', fg: '#fff', letter: 'S' },
  { id: 'amcplus',     name: 'AMC+',             url: 'https://www.amcplus.com/',               color: '#0b0b0b', fg: '#fff', letter: 'AMC' },
  { id: 'discovery',   name: 'discovery+',       url: 'https://www.discoveryplus.com/',         color: '#0a3bd6', fg: '#fff', letter: 'd+' },
  { id: 'fubo',        name: 'fuboTV',           url: 'https://www.fubo.tv/',                   color: '#F4511E', fg: '#fff', letter: 'fu' },
  { id: 'sling',       name: 'Sling TV',         url: 'https://www.sling.com/',                 color: '#1f6fd6', fg: '#fff', letter: 'Sl' },
  { id: 'philo',       name: 'Philo',            url: 'https://www.philo.com/',                 color: '#2e2e8a', fg: '#fff', letter: 'Ph' }
];
