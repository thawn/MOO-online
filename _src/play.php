<?php
/**
 * Database related functions:
 */

/**
 * Assemble a where clause from uids.
 *
 * @param array $data
 *        	array of the form: ( 'uids' => array of numbers or string containing comma separated numbers ).
 * @return string contains a where clause that filters for the given uids.
 */
function where_from_uids($data) {
	$where = '';
	if (array_key_exists( 'uids', $data ) && $data['uids']) {
		if (is_array( $data['uids'] )) {
			$uid_str = implode( ',', $data['uids'] );
		} else {
			$uid_str = $data['uids'];
		}
		$where = ' WHERE id IN (' . $uid_str . ')';
	}
	return $where;
}

/**
 * assemble a sql insert statement.
 *
 * Takes data stored in an array and converts it into a string that can be used to store the data in a mysql database.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param string $table
 *        	name of the database table.
 * @param array $rows
 *        	Data that should be stored in the table. An array of the form:
 *        	[0] => array ( "column_name" => value, "column2" => value2, ...)
 *        	[1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 * @return string Returns the sql statement that inserts the data into the database table.
 */
function assemble_sql_insert($dbh, $table, $rows) {
	$sql = 'INSERT INTO ' . $table . ' (`' . implode( "`, `", array_keys( $rows[0] ) ) . '`) VALUES ';
	$values = array ();
	foreach ( $rows as $row ) {
		$values[] = "(" . implode( ", ", array_map( array (
				$dbh,
				'quote' 
		), $row ) ) . ")";
	}
	$sql .= implode( ", ", $values );
	return $sql;
}

/**
 * Fetch a table from the database.
 * Group results by row.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $table
 *        	name of the database table.
 * @param string $where
 *        	where clause that specifies which rows should be fetched. By default the where clause is empty and all rows are fetched.
 * @return array Returns the database table as an array of the form:
 *         [0] => array ( "column_name" => value, "column2" => value2, ...)
 *         [1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 */
function get_db_data($dbh, $debug = false, $table = 'stars', $where = '') {
	$result = array ();
	foreach ( $dbh->query( 'SELECT * FROM ' . $table . $where ) as $row ) { // Fetch the data
		if ($debug > 2) {
			echo '<pre> row:';
			print_r( $row );
			echo '</pre>';
		}
		foreach ( $row as $key => $value ) {
			if (is_int( $key )) {
				unset( $row[$key] );
			}
		}
		$result[] = $row;
	}
	return $result;
}

/**
 * Fetch a table from the database.
 * Group results by column.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @return array Returns the contents as an array of the form:
 *         ['column_name'] => array ( "0" => value, "1" => value2, ...)
 *         ['column2'] => array ( "0" => othervalue, "1" => othervalue2, ...).
 */
function get_db_data_by_columns($dbh, $debug = false, $table = 'star_types', $where = '') {
	$result = get_db_data( $dbh, $debug, $table, $where );
	$result_by_column = array ();
	foreach ( $result as $row ) {
		foreach ( $row as $key => $val ) {
			if ($val !== NULL) {
				$result_by_column[$key][] = $val;
			}
		}
	}
	return $result_by_column;
}

/**
 * Store data in the database.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $table
 *        	name of the database table.
 * @param array $data
 *        	The data to be stored as array of the form:
 *        	[0] => array ( "column_name" => value, "column2" => value2, ...)
 *        	[1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 * @return array boolean return values of the execute function of the database statement handler.
 */
function store_data($dbh, $debug, $table, $data) {
	$set = [ ];
	foreach ( array_keys( reset( $data ) ) as $column ) {
		if ($column !== 'id') {
			$set[] = $column . '=:' . $column;
		}
	}
	$set = implode( ',', $set );
	$sth = $dbh->prepare( 'UPDATE ' . $table . ' SET ' . $set . ' WHERE id LIKE :id' );
	foreach ( $data as $row ) {
		$result[] = $sth->execute( $row );
	}
	return $result;
}

/**
 * get the star types table from the sql database.
 *
 * Star types are rearranged from the default returned by get_db_data because this makes
 * it easier to reassign and sum up the probability column.
 *
 * @param object $dbh
 *        	PDO database handler
 * @param int $debug
 *        	debugging level
 * @param string $galaxy_age
 *        	age of the galaxy. Must be either of 'old', 'new' or 'default';
 *        	determines which probability map to use for star type appearance (old => more red stars, young => more blue stars).
 * @return array
 */
function get_star_types($dbh, $debug, $galaxy_age = 'average') {
	switch ($galaxy_age) {
		case 'old' :
			$prob_type = 'prob_old';
			break;
		case 'young' :
			$prob_type = 'prob_old';
			break;
		default :
			$prob_type = 'prob';
	}
	if ($debug > 1) {
		echo '<pre> $prob_type:';
		print_r( $prob_type );
		echo '</pre>';
	}
	$star_types = get_db_data_by_columns( $dbh, $debug, 'star_types' );
	$star_types['prob'] = $star_types[$prob_type];
	if ($debug > 1) {
		echo '<pre> star types:';
		print_r( $star_types );
		echo '</pre>';
	}
	return $star_types;
}

/**
 * stores user input in the database
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param array $data
 *        	array of the form:
 *        	[table_name => [
 *        	id1 => [column_name1 => value1, column_name2 => value2 ...],
 *        	id2 => [column_name1 => value3, column_name2 => value4 ...]
 *        	],
 *        	table_name2 => [...]
 *        	].
 * @return array
 */
function store_user_input($dbh, $debug, $data) {
	$storable = get_db_data_by_columns( $dbh, $debug, 'user_writable_columns' );
	$sql = '';
	$result = [ ];
	foreach ( $storable as $table => $columns ) {
		if (array_key_exists( $table, $data ) && is_array( $data[$table] )) {
			$col_names = array_flip( array_values( $columns ) );
			$new_data = [ ];
			foreach ( $data[$table] as $id => $row ) {
				$new_data[$id] = array_intersect_key( $row, $col_names );
				$new_data[$id]['id'] = $id;
			}
			$result = array_merge( $result, store_data( $dbh, $debug, $table, $new_data ) );
		}
	}
	return $result;
}
/**
 * planet creation functions:
 */

/**
 * generate a random number, apply a bonus and make sure the number stays within the limits.
 *
 * @param int $min
 *        	lower limit.
 * @param int $max
 *        	upper limit.
 * @param int $bonuses
 *        	bonus added to random number (can also be negative).
 * @return int
 */
function rand_range_bonus($min, $max, $bonuses) {
	$input = mt_rand( $min, $max ) + $bonuses;
	if ($input < $min) {
		$input = $min;
	} elseif ($input > $max) {
		$input = $max;
	}
	return $input;
}

/**
 * assign specials to planets depending on star type and boni
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $star_type
 *        	star type.
 * @param array $star_types
 *        	array of available star types and associated boni.
 * @param array $planet_specials
 *        	array of available planet specials and associated boni/mali.
 * @return string comma separated list of specials.
 */
function assign_specials($dbh, $debug, $star_type, $star_types, $planet_specials) {
	$type_key = array_search( $star_type, $star_types['type'] );
	$special = array ();
	foreach ( array_unique( $planet_specials['applied_to'] ) as $bonus_target ) {
		$dice_roll = rand_range_bonus( 0, 100, $star_types[$bonus_target . '_bonus'][$type_key] );
		$candidates = array_keys( $planet_specials['applied_to'], $bonus_target );
		$current_special = '';
		foreach ( $candidates as $key ) {
			if ($planet_specials['prob_cutoff'][$key] < 50) {
				if ($dice_roll < $planet_specials['prob_cutoff'][$key]) {
					$current_special = $planet_specials['special'][$key];
					break;
				}
			} elseif ($planet_specials['prob_cutoff'][$key] > 50) {
				if ($dice_roll > $planet_specials['prob_cutoff'][$key]) {
					$current_special = $planet_specials['special'][$key];
				}
			}
		}
		if ($current_special) {
			$special[] = $current_special;
		}
	}
	if (empty( $special )) {
		return 'none';
	} else {
		return implode( ',', $special );
	}
}

/**
 * create planets for each star in the database
 *
 * planets are affected by the star type columns: mineral_bonus, eco_bonus, environment_bonus, size_bonus
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @return void
 */
function create_planets($dbh, $debug) {
	$stars = get_db_data( $dbh, $debug, 'stars' );
	$star_types = get_star_types( $dbh, $debug );
	$planet_environments = get_db_data( $dbh, $debug, 'planet_environments' );
	$planet_specials = get_db_data_by_columns( $dbh, $debug, 'planet_specials' );
	$num_environments = count( $planet_environments );
	$planet_sizes = get_db_data( $dbh, $debug, 'planet_sizes' );
	$num_sizes = count( $planet_sizes );
	$planets = array ();
	$letters = range( 'b', 'z' );
	foreach ( $stars as $star ) {
		$num_planets = floor( (mt_rand( 0, 6 ) + mt_rand( 0, 6 )) / 2);
		for($i = 0; $i < $num_planets; $i ++) {
			$type_key = array_search( $star['type'], $star_types['type'] );
			$env = rand_range_bonus( 0, $num_environments - 1, ($i == 3) + $star_types['environment_bonus'][$type_key] );
			$size = rand_range_bonus( 0, $num_sizes - 1, $star_types['size_bonus'][$type_key] );
			$planets[] = array (
					'star_id' => $star['id'],
					'name' => $star['name'] . ' ' . $letters[$i],
					'environment' => $planet_environments[$env]['environment'],
					'size' => $planet_sizes[$size]['size'],
					'special' => assign_specials( $dbh, $debug, $star['type'], $star_types, $planet_specials ),
					'max_pop' => round( $planet_sizes[$size]['population'] * $planet_environments[$env]['population_factor'] ) 
			);
		}
	}
	if ($debug > 1) {
		echo '<pre> planets:';
		print_r( $planets );
		echo '</pre>';
	}
	$sql = 'DROP TABLE IF EXISTS planets; CREATE TABLE IF NOT EXISTS planets
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		star_id INT NOT NULL,
		name varchar(255) CHARACTER SET utf8,
		environment varchar(30) CHARACTER SET utf8 DEFAULT "barren",
		size varchar(30) CHARACTER SET utf8 DEFAULT "medium",
		special TEXT CHARACTER SET utf8 DEFAULT "none",
		max_pop INT NOT NULL DEFAULT 0,
		owner_id INT,
		industry FLOAT DEFAULT 0,
		population FLOAT DEFAULT 0,
		pop_growth FLOAT DEFAULT 0,
		research FLOAT DEFAULT 0,
		defense INT DEFAULT 0,
		gdp FLOAT DEFAULT 0,
		focus varchar(30) CHARACTER SET utf8 DEFAULT "industryResources",
        shipResources INT DEFAULT 0,
        defenseResources INT DEFAULT 0,
        industryResources INT DEFAULT 100,
        ecoResources INT DEFAULT 0,
        researchResources INT DEFAULT 0,
 		PRIMARY KEY (id)
	);';
	
	$sql .= assemble_sql_insert( $dbh, 'planets', $planets );
	if ($debug) {
		echo '<pre> sql:';
		print_r( $sql );
		echo '</pre>';
	}
	
	$dbh->exec( $sql );
}

/**
 * galaxy creation functions:
 */

/**
 * modify the probability of a star appearing depending on the color of the galaxy map at the position
 *
 * @param int $rgb
 *        	color index as returned by imagecolorat.
 * @param string $type
 *        	star type (e.g. red-dwarf).
 * @param int $prob
 *        	probability of said star type to appear.
 * @param int $sum_prob
 *        	sum of all probabilities. The actual probability is calculated as $prob/$sum_prob.
 * @return float weighted probability of a certain star type to appear at this position of the star map.
 */
function weigh_probabilities($rgb, $type, $prob, $sum_prob) {
	if ($rgb === 0) {
		return 0;
	}
	if ($rgb) {
		$r = ($rgb >> 16) & 0xFF;
		$g = ($rgb >> 8) & 0xFF;
		$b = $rgb & 0xFF;
		switch ($type) {
			case "red-dwarf" :
			case "red" :
			case "neutron" :
			case "blackhole" :
				return $prob * ($r / 128) / $sum_prob;
			case "orange" :
				return $prob * ((2 * $r + $g) / 384) / $sum_prob;
			case "yellow" :
				return $prob * (($r + $g) / 255) / $sum_prob;
			case "white" :
				return $prob * (($r + $g + $b) / 384) / $sum_prob;
			case "blue" :
				return $prob * ($b / 128) / $sum_prob;
			default :
				return $prob / $sum_prob;
		}
	} else {
		return $prob / $sum_prob;
	}
}

/**
 * creates a new galaxy.
 * Overwrites any existing galaxy.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $filename
 *        	Path to an image file to be used to calculate probability of a certain colored star to
 *        	appear. The more reddish the image, the higher the probability of a red star, the more bluish, the higher
 *        	the probability of a blue star.
 * @param int $num_stars
 *        	Total number of stars in the galaxy.
 * @param string $age
 *        	Age of the galaxy one of: default, old, young. The age of the galaxy affects the frequency of star types.
 *        	Old galaxies have fewer blue stars and more red stars.
 * @return void
 */
function create_galaxy($dbh, $debug, $num_stars = 50, $num_players = 2, $filename = 'assets/images/galaxy_maps/m101_probability_map.png', $age = "") {
	if ($num_stars < $num_players) {
		throw new Exception( 'Number of players must be less than number of stars.' );
	}
	if (file_exists( $filename )) {
		$probability_map = imagecreatefrompng( $filename );
	} else {
		$probability_map = imagecreate( 100, 100 );
		imagefill( $probability_map, 0, 0, $grey );
	}
	$grey = imagecolorallocate( $probability_map, 128, 128, 128 );
	$star_margin = 3;
	$black = imagecolorallocate( $probability_map, 0, 0, 0 );
	$xmax = imagesx( $probability_map ) - $star_margin;
	$ymax = imagesy( $probability_map ) - $star_margin;
	$star_types = get_star_types( $dbh, $debug, $age );
	$star_names = $dbh->query( 'SELECT name FROM star_names' )->fetchAll( PDO::FETCH_COLUMN, 0 );
	$used_star_names = array_fill( 0, count( $star_names ), 0 );
	if ($debug > 1) {
		echo '<pre> star names:';
		print_r( $star_names );
		echo '</pre>';
	}
	$player_domain_cols_rows = ceil( sqrt( $num_players ) );
	$player_domain_size = 1 / $player_domain_cols_rows;
	$num_domains = $player_domain_cols_rows ** 2;
	$player_domains = [ ];
	for($i = 0; $i < $num_domains; $i ++) {
		$r = floor( $i / $player_domain_cols_rows );
		$c = $i % $player_domain_cols_rows;
		$player_domains[$i]['x1'] = round( ($c * $player_domain_size + 0.2 * $player_domain_size) * $xmax );
		$player_domains[$i]['x2'] = round( (($c + 1) * $player_domain_size - 0.2 * $player_domain_size) * $xmax );
		$player_domains[$i]['y1'] = round( ($r * $player_domain_size + 0.2 * $player_domain_size) * $ymax );
		$player_domains[$i]['y2'] = round( (($r + 1) * $player_domain_size - 0.2 * $player_domain_size) * $ymax );
	}
	$threshold = 0.01;
	$safe_counter = 0;
	$stars = array ();
	$sum_prob = array_sum( $star_types['prob'] );
	$star_count = 0;
	while ( $star_count < $num_stars && $safe_counter < 1000000 ) {
		$safe_counter ++;
		if ($star_count < $num_players) {
			$domain = array_rand( $player_domains );
			$x = mt_rand( $player_domains[$domain]['x1'], $player_domains[$domain]['x2'] );
			$y = mt_rand( $player_domains[$domain]['y1'], $player_domains[$domain]['y2'] );
			unset( $player_domains[$domain] );
			$type = 'yellow';
			$prob = $sum_prob;
			$rgb = $grey;
		} else {
			$x = mt_rand( $star_margin, $xmax );
			$y = mt_rand( $star_margin, $ymax );
			$rgb = imagecolorat( $probability_map, $x, $y );
			$type_k = array_rand( $star_types['type'] );
			$type = $star_types['type'][$type_k];
			$prob = $star_types['prob'][$type_k] * (mt_rand( 0, 100 ) / 100);
		}
		if (weigh_probabilities( $rgb, $type, $prob, $sum_prob ) > $threshold) {
			$name_k = array_rand( $star_names );
			$name = ($used_star_names[$name_k]) ? $star_names[$name_k] . ' ' . $used_star_names[$name_k] : $star_names[$name_k];
			$stars[] = array (
					'x' => $x / ($xmax + $star_margin),
					'y' => $y / ($ymax + $star_margin),
					'name' => $name,
					'type' => $type 
			);
			$used_star_names[$name_k] += 1;
			imagesetpixel( $probability_map, $x, $y, $black );
			$star_count ++;
		}
	}
	if ($debug > 2) {
		echo '<pre> stars:';
		print_r( $stars );
		echo '</pre>';
	}
	$sql = 'DROP TABLE IF EXISTS stars; CREATE TABLE IF NOT EXISTS stars
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		type varchar(30) CHARACTER SET utf8 DEFAULT "red",
		name varchar(255) CHARACTER SET utf8,
		x FLOAT NOT NULL,
		y FLOAT NOT NULL,
		PRIMARY KEY (id)
	);';
	
	$sql .= assemble_sql_insert( $dbh, 'stars', $stars );
	if ($debug) {
		echo '<pre> sql:';
		print_r( $sql );
		echo '</pre>';
	}
	$dbh->exec( $sql );
	create_planets( $dbh, $debug );
	create_players( $dbh, $debug, false, $num_players );
	create_homeworlds( $dbh, $debug );
}

/**
 * create a random color for a user.
 *
 * @param string $username
 *        	Name of the user.
 * @return string
 */
function usercolor($username) {
	$colorStep = 24;
	$range = 8 * $colorStep;
	$factor = $range / 256;
	$offset = 255 - $range;
	
	$base_hash = substr( md5( $username ), 0, 6 );
	$colors = [ ];
	for($i = 0; $i < 3; $i ++) {
		$colors[$i] = hexdec( substr( $base_hash, $i * 2, 2 ) );
		$colors[$i] = floor( (floor( $colors[$i] * $factor ) + $offset) / $colorStep ) * $colorStep;
	}
	return sprintf( '#%02x%02x%02x', $colors[0], $colors[1], $colors[2] );
}

/**
 * create players.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param array $players
 *        	Players name and species. Array of the form:
 *        	0 => [ 'name' => 'Player 1', 'species' => 'Human']
 * @return array
 */
function create_players($dbh, $debug, $players, $num_players = 2) {
	if (! $players) {
		$players = [ ];
		for($i = 0; $i < $num_players; $i ++) {
			$players[$i] = array (
					'name' => 'Player ' . ($i + 1),
					'species' => 'Human',
					'color' => usercolor( 'Player ' . ($i + 1) ) 
			);
		}
	}
	$dbh->exec( 'DROP TABLE IF EXISTS players; CREATE TABLE IF NOT EXISTS players
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		name varchar(255) CHARACTER SET utf8 NOT NULL,
		color varchar(255) CHARACTER SET utf8 NOT NULL,
		species varchar(255) CHARACTER SET utf8 DEFAULT "Human",
		homeworld_name varchar(255) CHARACTER SET utf8 DEFAULT "Earth",
		optimal_env varchar(255) CHARACTER SET utf8 NOT NULL DEFAULT "terran",
		research FLOAT NOT NULL DEFAULT 1,
		industry FLOAT NOT NULL DEFAULT 1,
		population_growth FLOAT NOT NULL DEFAULT 1.05, 
		factory_cost INT NOT NULL DEFAULT 10,
		waste FLOAT NOT NULL DEFAULT 1,
		waste_cost FLOAT NOT NULL DEFAULT 0.5,
 		PRIMARY KEY (id)
	)' );
	$sth = $dbh->prepare( 'INSERT INTO players (
name,
color,
species,
homeworld_name,
optimal_env, 
research,
industry,
population_growth,
factory_cost,
waste,
waste_cost
) SELECT
:name,
:color,
name,
homeworld_name,
optimal_env,
research,
industry,
population_growth,
factory_cost,
waste,
waste_cost
FROM species WHERE name LIKE :species' );
	foreach ( $players as $player ) {
		$sth->execute( $player );
	}
	return get_db_data( $dbh, $debug, 'players' );
}

/**
 * create a homeworld for each player.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @return void
 */
function create_homeworlds($dbh, $debug) {
	$players = get_db_data( $dbh, $debug, 'players' );
	
	$sql = '';
	$insert_planet = $dbh->prepare( 'INSERT INTO planets (
star_id,
name,
environment,
size,
special,
max_pop,
owner_id,
population
) SELECT
:star_id,
:name,
species.optimal_env,
species.planet_size,
species.planet_special,
planet_sizes.population * planet_environments.population_factor,
:owner,
species.planet_start_pop
FROM species, planet_sizes, planet_environments
WHERE species.name LIKE :species
AND planet_sizes.size LIKE species.planet_size
AND planet_environments.id=12');
	$update_planet = $dbh->prepare( 'UPDATE planets
JOIN (species, planet_sizes, planet_environments) ON (species.name LIKE :species
AND planet_sizes.size LIKE species.planet_size
AND planet_environments.id=12)
SET
planets.star_id = :star_id,
planets.name = :name,
planets.environment = species.optimal_env,
planets.size = species.planet_size,
planets.special = species.planet_special,
planets.max_pop = planet_sizes.population * planet_environments.population_factor,
planets.owner_id = :owner,
planets.population = species.planet_start_pop
WHERE planets.id LIKE :id
' );
	foreach ( $players as $player ) {
		$planets = get_db_data( $dbh, $debug, 'planets', ' WHERE star_id=' . $player['id'] );
		$num_planets = count( $planets );
		if ($num_planets) {
			$planet = mt_rand( 0, $num_planets );
			$update_planet->execute( array (
					':id' => $planets[$planet]['id'],
					':star_id' => $planets[$planet]['star_id'],
					':species' => $player['species'],
					':owner' => $player['id'],
					':name' => $player['homeworld_name'] 
			) );
		} else {
			$insert_planet->execute( array (
					':star_id' => $player['id'],
					':species' => $player['species'],
					':owner' => $player['id'],
					':name' => $player['homeworld_name'] 
			) );
		}
	}
}

/**
 * functions to process next turn:
 */

/**
 * Calculate population growth.
 *
 * Population grows exponentially until about 90 % of the planets maximum.
 * At that point the growth slows down until the maximum population is reached.
 * If the population is greater than the maximum population (because the planet became less hospitable),
 * the population declines exponentially until it reaches the new maximum.
 *
 * @param float $pop
 *        	Current population.
 * @param float $growth
 *        	Exponent of population growth. Default: 1.05.
 * @param int $max_pop
 *        	Population maximum for planet.
 * @return float New population after next turn.
 */
function calculate_population_growth($pop, $growth = 1.05, $max_pop) {
	if ($pop < $max_pop) {
		$new_pop = $pop ^ $growth;
		if ($new_pop < 0.9 * $max_pop) {
			$pop = $new_pop;
		} else {
			$pop += ($max_pop - $pop) * 10 * ($growth - 1) + ($growth - 1);
		}
		if ($pop > $max_pop) {
			$pop = $max_pop;
		}
	} elseif ($pop > $max_pop) {
		$pop -= 0.5 + ($max_pop - $pop) / 2;
		if ($pop < $max_pop) {
			$pop = $max_pop;
		}
	}
	return $pop;
}
function next_turn($dbh, $debug) {
	$players = get_db_data( $dbh, $debug, 'players' );
	$data = [ ];
	foreach ( $players as $player ) {
		$planets = get_db_data( $dbh, $debug, 'planets', 'WHERE owner_id=' . $player['id'] );
		foreach ( $planets as $id => $planet ) {
			$planets[$id]['population'] = calculate_population_growth( $planet['population'], $player['population_growth'], $planet['max_pop'] );
			$planets[$id]['industry'] = $planets[$id]['population'] * 1;
		}
	}
}

/*
 * actual code below
 */

/**
 *
 * @var int $debug debug level. 0 means no debugging.
 */
$debug = 0;

/**
 *
 * @var string $db Name of the database. Hardcoded for now.
 */
$db = "mooo";

/**
 *
 * @var string $table Name of the database table. Hardcoded for now.
 */
$table = "stars";

/**
 *
 * @var string $user Name of the database user. Hardcoded for now.
 */
$user = "mooo";

/**
 *
 * @var string $pw Password for the database user. Hardcoded for now.
 */
$pw = "mooo";

try {
	/**
	 *
	 * @var PDO $dbh Database handler object.
	 */
	$dbh = new PDO( 'mysql:host=localhost;dbname=' . $db, $user, $pw, array (
			PDO::ATTR_PERSISTENT => true 
	) );
} catch ( PDOException $e ) {
	print "Error!: " . $e->getMessage() . "<br/>";
	die();
}

$action = 'get_stars';
$result = [ ];

if ($_GET) {
	if (isset( $_GET["action"] )) {
		$action = $_GET["action"];
	}
}
$data = [ ];
if ($_POST) {
	if ($debug) {
		echo '<pre> POST:';
		print_r( $_POST );
		echo '</pre>';
	}
	if (isset( $_POST['data'] )) {
		$data = $_POST['data'];
	}
}

switch ($action) {
	case 'get_players' :
		$result = get_db_data( $dbh, $debug, 'players' );
		break;
	case 'new_galaxy' :
		$num_stars = 50;
		$num_players = 2;
		if (array_key_exists( 'num_stars', $data ) && $data['num_stars']) {
			$num_stars = $data['num_stars'];
		}
		if (array_key_exists( 'num_players', $data ) && $data['num_players']) {
			$num_players = intval( $data['num_players'] );
		}
		create_galaxy( $dbh, $debug, $num_stars, $num_players );
	case 'get_stars' :
		$where = where_from_uids( $data );
		$result = get_db_data( $dbh, $debug, 'stars', $where );
		break;
	case 'get_planets' :
		$where = where_from_uids( $data );
		$result = get_db_data( $dbh, $debug, 'planets', $where );
		break;
	case 'store_user_input' :
		$result = array (
				'message' => 'Error: could not store user input.' 
		);
		try {
			$updates = store_user_input( $dbh, $debug, $data );
			$result['data'] = array_sum( $updates );
			$result['details'] = $updates;
			$result['message'] = 'Updated ' . $result['data'] . ' rows.';
		} catch ( Exception $e ) {
			$result['message'] = $e->getMessage();
		}
		break;
	case 'end_turn' :
		break;
}
if ($debug) {
	header( 'content-type: text/html; charset=utf-8' );
} else {
	header( 'content-type: application/json; charset=utf-8' );
}
header( "Access-Control-Allow-Origin: *" );
if ($debug) {
	echo '<pre>';
}
echo json_encode( $result );
if ($debug) {
	echo '</pre>';
}
// Close the connection
$dbh = null;
?>