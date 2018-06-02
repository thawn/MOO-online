<?php
/**
 * Database related functions:
 */
require 'db_tables.php';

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
		$num_planets = floor( (mt_rand( 0, 6 ) + mt_rand( 0, 6 )) / 2 );
		for($i = 0; $i < $num_planets; $i ++) {
			$type_key = array_search( $star['type'], $star_types['type'] );
			$env = rand_range_bonus( 0, $num_environments - 2, ($i == 3) + $star_types['environment_bonus'][$type_key] );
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
	reset_planets( $dbh, $debug );
	add_planets( $dbh, $planets );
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
			for ( $xc = $x - 1; $xc < $x + 2; $xc++) {
				for ( $yc = $y - 1; $yc < $y + 2; $yc++) {
					imagesetpixel( $probability_map, $xc, $yc, $black );
				}
			}
			$star_count ++;
		}
	}
	if ($debug > 2) {
		echo '<pre> stars:';
		print_r( $stars );
		echo '</pre>';
	}
	reset_stars( $dbh, $debug );
	add_stars( $dbh, $stars );
	create_planets( $dbh, $debug );
	create_players( $dbh, $debug, false, $num_players );
	create_homeworlds( $dbh, $debug );
}

/**
 * Player creation functions:
 */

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
	reset_players( $dbh );
	add_players( $dbh, $players );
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
	$planet_specials = get_db_data_by_columns( $dbh, $debug, 'planet_specials' );
	foreach ( $players as $player ) {
		$planets = get_db_data( $dbh, $debug, 'planets', 'WHERE star_id=' . $player['id'] );
		$num_planets = count( $planets );
		/**
		 *
		 * @todo : make sure the planets in the start solar system have approximately the same value for all players
		 */
		if ($num_planets) {
			$planet = mt_rand( 0, $num_planets - 1 );
			update_homeworld( $dbh, $planets[$planet], $player );
		} else {
			add_homeworld( $dbh, $player );
		}
		$homeworlds = get_db_data( $dbh, $debug, 'planets', 'WHERE owner_id=' . $player['id'] );
		$homeworlds[0]['stats'] = json_encode(calculate_planet_stats( $homeworlds[0], $player, $planet_specials ));
		store_data($dbh, $debug, 'planets', $homeworlds);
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
function calculate_population_growth($pop, $growth = 0.07, $max_pop) {
	if ($pop < $max_pop) {
		$new_pop = $pop + $pop * $growth;
		if ($new_pop < 0.8 * $max_pop) {
			$pop = $new_pop;
		} else {
			$pop += ($max_pop - $pop) * $growth * 3 + $growth * $max_pop / 10;
		}
		if ($pop > $max_pop) {
			$pop = $max_pop;
		}
	} elseif ($pop > $max_pop) {
		$pop -= 0.05 + ($pop - $max_pop) / 2;
		if ($pop < $max_pop) {
			$pop = $max_pop;
		}
	}
	if ($pop < 0.1) {
		$pop = 0.1;
	}
	return $pop;
}

/**
 * Calculate the current stats for a planet.
 *
 * @param array $planet
 *        	array containing the planet data.
 * @param array $player
 *        	array containing the player data.
 * @param unknown $planet_specials        	
 * @return array
 */
function calculate_planet_stats($planet, $player, $planet_specials) {
	$stats = [ ];
	$stats['useable_industry'] = $planet['industry'] < $player['industry_per_capita'] * $planet['population'] ? $planet['industry'] : $player['industry_per_capita'] * $planet['population'];
	$stats['max_industry'] = $planet['max_pop'] * $player['industry_per_capita'];
	$stats['current_gdp'] = $planet['population'] * 10 + $stats['useable_industry'];
	$stats['clean_eco_cost'] = $stats['useable_industry'] * $player['waste'] * $player['waste_cost'];
	$bonus['industry'] = $player['gdp'];
	$bonus['research'] = $player['research'];
	$bonus['pop_growth'] = $player['pop_growth'];
	$specials = explode( ',', $planet['special'] );
	foreach ( $specials as $special ) {
		$key = array_search( $special, $planet_specials['special'] );
		if ($key !== FALSE) {
			$bonus[$planet_specials['applied_to'][$key]] *= $planet_specials['bonus_factor'][$key];
		}
	}
	$stats['bonus'] = $bonus;
	return $stats;
}

/**
 * make sure that the total sum of all resource allocation sliders is 100.
 *
 * @param array $planet
 *        	array containing the planet data.
 * @throws Exception if the total sum of all resource allocation sliders is not 100
 * @return array containing the planet data.
 */
function ensure_slider_sum($planet) {
	$sliderSum = $planet['shipResources'];
	$sliderSum += $planet['defenseResources'];
	$sliderSum += $planet['industryResources'];
	$sliderSum += $planet['ecoResources'];
	$sliderSum += $planet['researchResources'];
	if ($sliderSum != 100) {
		throw new Exception( 'The total sum of all resource allocation sliders must be 100.' );
	}
	return $planet;
}

/**
 * Update planets according to the game rules.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param array $player
 *        	array containing the player data.
 */
function update_planets($dbh, $debug, $player) {
	$planets = get_db_data( $dbh, $debug, 'planets', 'WHERE owner_id=' . $player['id'] );
	$planet_specials = get_db_data_by_columns( $dbh, $debug, 'planet_specials' );
	$research_output = 0;
	foreach ( $planets as $id => $planet ) {
		$planets[$id] = ensure_slider_sum($planets[$id]);
		$stats = calculate_planet_stats( $planets[$id], $player, $planet_specials );
		$planets[$id]['stats'] = json_encode($stats);
		/**
		 *
		 * @todo produce ships
		 *       $ship_production = $planets[$id]['shipResources'] / 100 * $stats['current_gdp'] * $bonus['industry'];
		 */
		$planets[$id]['defense'] += $planets[$id]['defenseResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['industry'] / $player['defense_cost'];
		$surplus_eco = $planets[$id]['ecoResources'] / 100 * $stats['current_gdp'] - $stats['clean_eco_cost'];
		if ($surplus_eco > 0) {
			/**
			 *
			 * @todo : terraforming
			 */
			$popgrowth_eco = $surplus_eco;
			if ($planets[$id]['pollution'] > 0) {
				$popgrowth_eco -= $planets[$id]['pollution'];
				if ($popgrowth_eco < 0) {
					$popgrowth_eco = 0;
				}
				$planets[$id]['pollution'] -= $surplus_eco;
				if ($planets[$id]['pollution'] < 0) {
					$planets[$id]['pollution'] = 0;
				}
			}
			$planets[$id]['population'] += $popgrowth_eco / $player['additional_pop_cost'];
		} else {
			$planets[$id]['pollution'] += abs( $surplus_eco );
		}
		$effective_max_pop = $planets[$id]['max_pop'] - $planets[$id]['pollution'] / 10;
		if ($effective_max_pop < 0.1) {
			$effective_max_pop = 0.1;
			$planets[$id]['shipResources'] = 0;
			$planets[$id]['defenseResources'] = 0;
			$planets[$id]['industryResources'] = 0;
			$planets[$id]['ecoResources'] = 100;
			$planets[$id]['researchResources'] = 0;
		}
		$planets[$id]['population'] = calculate_population_growth( $planets[$id]['population'], $stats['bonus']['pop_growth'], $effective_max_pop );
		$planets[$id]['industry'] += $planets[$id]['industryResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['industry'] / $player['industry_cost'];
		if ($planets[$id]['industry'] > $stats['max_industry']) {
			$planets[$id]['industry'] = $stats['max_industry'];
		}
		$research_output += $planets[$id]['researchResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['research'];
	}
	store_data( $dbh, $debug, 'planets', $planets );
	return $research_output;
}

/**
 * Advance the game by one turn.
 *
 * Update planets according to the game rules.
 *
 * @todo : Ship production and movement.
 * @todo : Perform research and update players accordingly.
 *      
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 */
function next_turn($dbh, $debug) {
	$players = get_db_data( $dbh, $debug, 'players' );
	$data = [ ];
	foreach ( $players as $player ) {
		$research_output = update_planets( $dbh, $debug, $player );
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
	case 'get_game_data' :
		$result['players'] = get_db_data( $dbh, $debug, 'players' );
		$result['planet_specials'] = get_db_data_by_columns( $dbh, $debug, 'planet_specials' );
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
	case 'next_turn' :
		next_turn( $dbh, $debug );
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