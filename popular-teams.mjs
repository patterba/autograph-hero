// Sport and teams (today's franchise names, longest stay first) for big names who have no confirmed row in
// public.athletes, so a search for them on /events/ can still suggest related signings (relatedIndex()
// in build.mjs). A confirmed athletes row with teams wins over this. One line: sport | team, team | names.
// A line with no team means the sport alone; "@Category" instead of a sport is for non-athletes.
// Only used to pick suggestions; never shown as a fact about the player.
const LINES = `
football|Detroit Lions|Barry Sanders
football|New England Patriots, Tampa Bay Buccaneers|Tom Brady
football|Indianapolis Colts, Denver Broncos|Peyton Manning
football|Kansas City Chiefs|Patrick Mahomes, Travis Kelce
football|New York Giants|Eli Manning
football|Green Bay Packers|Aaron Rodgers
football|Miami Dolphins|Dan Marino
football|Dallas Cowboys|Troy Aikman, Emmitt Smith, Michael Irvin
football|Chicago Bears|Walter Payton
football|Atlanta Falcons, Dallas Cowboys, San Francisco 49ers|Deion Sanders
football|Minnesota Vikings, New England Patriots|Randy Moss
football|San Francisco 49ers, Dallas Cowboys, Philadelphia Eagles|Terrell Owens
football|Seattle Seahawks|Marshawn Lynch, Russell Wilson, Richard Sherman, Steve Largent, Walter Jones
football|Baltimore Ravens|Ray Lewis, Ed Reed, Lamar Jackson
football|Cincinnati Bengals|Joe Burrow
football|Philadelphia Eagles|Jalen Hurts
football|New York Giants, Cleveland Browns|Odell Beckham Jr.
football|Arizona Cardinals|Marvin Harrison Jr.
baseball|Los Angeles Dodgers, Los Angeles Angels|Shohei Ohtani
baseball|Los Angeles Angels|Mike Trout
baseball|Seattle Mariners|Ichiro Suzuki, Julio Rodríguez
baseball|Seattle Mariners, Cincinnati Reds|Ken Griffey Jr.
baseball|Los Angeles Dodgers|Sandy Koufax, Clayton Kershaw
baseball|Los Angeles Dodgers, Boston Red Sox|Mookie Betts
baseball|Atlanta Braves|Hank Aaron, Chipper Jones, Ronald Acuña Jr.
baseball|San Francisco Giants|Willie Mays
baseball|San Francisco Giants, Pittsburgh Pirates|Barry Bonds
baseball|New York Yankees|Mickey Mantle, Aaron Judge
baseball|Houston Astros, Texas Rangers|Nolan Ryan
baseball|St. Louis Cardinals, Los Angeles Angels|Albert Pujols
baseball|Detroit Tigers|Miguel Cabrera
baseball|Athletics, Texas Rangers|Jose Canseco
baseball|Cincinnati Reds, Philadelphia Phillies|Pete Rose
baseball|Athletics, New York Yankees|Rickey Henderson
baseball|San Diego Padres|Tony Gwynn, Fernando Tatis Jr.
baseball|Philadelphia Phillies|Mike Schmidt
baseball|Philadelphia Phillies, Washington Nationals|Bryce Harper
baseball|Boston Red Sox, New York Yankees|Wade Boggs
baseball|Chicago Cubs|Ryne Sandberg
baseball|Cleveland Guardians, Philadelphia Phillies|Jim Thome
baseball|Washington Nationals, Los Angeles Angels|Vladimir Guerrero
baseball|Toronto Blue Jays|Vladimir Guerrero Jr.
baseball|Kansas City Royals|Bobby Witt Jr.
baseball|New York Mets, Washington Nationals|Juan Soto
baseball|Pittsburgh Pirates|Paul Skenes
basketball|Chicago Bulls|Michael Jordan, Scottie Pippen
basketball|Cleveland Cavaliers, Los Angeles Lakers, Miami Heat|LeBron James
basketball|Golden State Warriors|Stephen Curry
basketball|San Antonio Spurs|Victor Wembanyama
basketball|Indiana Fever|Caitlin Clark
basketball|Oklahoma City Thunder, Brooklyn Nets, Golden State Warriors|Kevin Durant
basketball|Los Angeles Lakers, Milwaukee Bucks|Kareem Abdul-Jabbar
basketball|Los Angeles Lakers, Orlando Magic|Shaquille O'Neal
basketball|Philadelphia 76ers|Allen Iverson
basketball|Philadelphia 76ers, Phoenix Suns|Charles Barkley
basketball|Houston Rockets|Hakeem Olajuwon
basketball|Dallas Mavericks|Dirk Nowitzki, Luka Dončić
basketball|Miami Heat|Dwyane Wade
basketball|Milwaukee Bucks|Giannis Antetokounmpo
basketball|Denver Nuggets|Nikola Jokić
basketball|Minnesota Timberwolves|Anthony Edwards
basketball|Seattle Storm|Sue Bird
hockey|Edmonton Oilers, Los Angeles Kings|Wayne Gretzky
hockey|Edmonton Oilers|Connor McDavid
hockey|Pittsburgh Penguins|Mario Lemieux, Sidney Crosby, Jaromir Jagr
hockey|Boston Bruins|Bobby Orr
hockey|Edmonton Oilers, New York Rangers|Mark Messier
hockey|Detroit Red Wings|Steve Yzerman
hockey|Montreal Canadiens, Colorado Avalanche|Patrick Roy
hockey|Washington Capitals|Alex Ovechkin
hockey|Toronto Maple Leafs|Auston Matthews
hockey|Chicago Blackhawks|Connor Bedard
soccer||Lionel Messi, Cristiano Ronaldo, David Beckham, Pelé
boxing||Mike Tyson, Floyd Mayweather Jr., Manny Pacquiao, Evander Holyfield
golf||Tiger Woods, Jack Nicklaus
wrestling||Hulk Hogan, Ric Flair, Steve Austin, Dwayne Johnson, The Undertaker, John Cena, Cody Rhodes, Roman Reigns
mma||Conor McGregor
racing||Dale Earnhardt Jr., Jeff Gordon
@Sports||Tony Hawk, Serena Williams
@Entertainment||Mark Hamill, Harrison Ford, William Shatner, Keanu Reeves, Arnold Schwarzenegger, Sylvester Stallone, Christopher Lloyd, Michael J. Fox, Robert Englund
@Authors||Stephen King
@Musicians||Taylor Swift, Ozzy Osbourne, Alice Cooper
`;
const split = (t) => t.split(',').map((x) => x.trim()).filter(Boolean);
export const POPULAR_TEAMS = LINES.trim().split('\n').flatMap((l) => {
  const [kind, teams, names] = l.split('|');
  const cat = kind[0] === '@' ? kind.slice(1) : 'Sports';
  return split(names).map((name) => ({ name, sport: kind[0] === '@' ? '' : kind, category: cat, teams: split(teams) }));
});
