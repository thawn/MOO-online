<?php
/*
 * function declarations:
 */
function where_from_uids($data) {
	$where = '';
	if (array_key_exists('uids', $data) && $data['uids']) {
		if (is_array( $data['uids'] )) {
			$uid_str = implode( ',', $data['uids'] );
		} else {
			$uid_str = $data['uids'];
		}
		$where = ' WHERE id IN (' . $uid_str . ')';
	}
	return $where;
}
function rand_range_bonus($min, $max, $bonuses) {
	/*
	 * generate a random number, apply a bonus and make sure the number stays within the limits
	 *
	 * $min: int lower limit
	 *
	 * $max: int upper limit
	 *
	 * $bonuses: int bonus added to random number (can also be negative)
	 */
	$input = mt_rand( $min, $max ) + $bonuses;
	if ($input < $min) {
		$input = $min;
	} elseif ($input > $max) {
		$input = $max;
	}
	return $input;
}
function assemble_sql_insert($dbh, $table, $rows) {
	/*
	 * assemble an array of the form:
	 * [0] => array ( "column_name" => value, "column2" => value2, ...)
	 * [1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...)
	 * into a sql INSERT statement of the form ('value', 'value',...),('othervalue','othervalue2',...)
	 */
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
function get_db_data($dbh, $debug = false, $table = 'stars', $where = '') {
	/*
	 * fetch a table from the database and return the contents as an array of the form:
	 * [0] => array ( "column_name" => value, "column2" => value2, ...)
	 * [1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...)
	 */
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
function get_db_data_by_columns($dbh, $debug = false, $table = 'star_types', $where = '') {
	/*
	 * fetch a table from the database and return the contents as an array of the form:
	 * ['column_name'] => array ( "0" => value, "1" => value2, ...)
	 * ['column2'] => array ( "0" => othervalue, "1" => othervalue2, ...)
	 */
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
function get_star_types($dbh, $debug, $galaxy_age = 'average') {
	/*
	 * get the star types table from the sql database. Star types are rearranged from the default returned
	 * by get_db_data because this makes it easier to reassign and sum up the probability column.
	 *
	 * $dbh: object database handler
	 *
	 * $debug: string debug level
	 *
	 * $galaxy_age: string: one of 'old', 'new', 'default';
	 * determines which probability map to use for star type appearance (old => more red stars, young => more blue stars)
	 *
	 */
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
function assign_specials($dbh, $debug, $star_type, $star_types, $planet_specials) {
	/*
	 * assign specials to planets depending on star type and boni
	 *
	 * $dbh: object: PDO database handler
	 *
	 * $debug: int debugging level
	 *
	 * $star_type: string star type
	 *
	 * $planet_specials: array content of db table planet_specials
	 */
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
function create_planets($dbh, $debug) {
	/*
	 * create planets for each star in the database
	 * planets are affected by the star type columns: mineral_bonus, eco_bonus, environment_bonus, size_bonus
	 */
	$stars = get_db_data( $dbh, $debug, 'stars' );
	$star_types = get_star_types( $dbh, $debug );
	$planet_environments = get_db_data( $dbh, $debug, 'planet_environments' );
	$planet_specials = get_db_data_by_columns( $dbh, $debug, 'planet_specials' );
	$num_environments = count( $planet_environments );
	$planet_sizes = get_db_data( $dbh, $debug, 'planet_sizes' );
	$num_sizes = count( $planet_sizes );
	$planets = array ();
	foreach ( $stars as $star ) {
		$letters = range( 'b', 'z' );
		$num_planets = floor( sqrt( mt_rand( 0, 16 ) ) );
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
		industry INT DEFAULT 0,
		population INT DEFAULT 0,
		pop_growth INT DEFAULT 0,
		research INT DEFAULT 0,
		defense INT DEFAULT 0,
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
function weigh_probabilities($rgb, $type, $prob, $sum_prob) {
	/*
	 * modify the probability of a star appearing depending on the color of the galaxy map at the position
	 *
	 * $rgb: color index as returned by imagecolorat
	 *
	 * $type: start type (e.g. red-dwarf)
	 *
	 * $prob: probability of said star type to appear
	 *
	 * $sum_prob:
	 */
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
function create_galaxy($dbh, $debug, $num_stars = 50, $filename = 'assets/images/M101/m101_probability_map.png', $age = "") {
	/*
	 * creates a fresh galaxy.
	 *
	 * $filename: String. Path to an image file to be used to calculate probability of a certain colored star to appear.
	 * the more reddish the image, the higher the probability of a red star, the more bluish, the higher
	 * the probability of a blue star.
	 *
	 * $num_stars: Integer, total number of stars in the galaxy.
	 *
	 * $age: string: default, old, young. The age of the galaxy affects the frequency of star types. Old galaxies have fewer blue stars and more red stars.
	 */
	if (file_exists( $filename )) {
		$probability_map = imagecreatefrompng( $filename );
	} else {
		$probability_map = imagecreate( 100, 100 );
		$grey = imagecolorallocate( $probability_map, 128, 128, 128 );
		imagefill( $probability_map, 0, 0, $grey );
	}
	$star_margin = 3;
	$black = imagecolorallocate( $probability_map, 0, 0, 0 );
	$xmax = imagesx( $probability_map ) - $star_margin;
	$ymax = imagesy( $probability_map ) - $star_margin;
	$star_count = 0;
	$star_types = get_star_types( $dbh, $debug, $age );
	$star_names = $dbh->query( 'SELECT name FROM star_names' )->fetchAll( PDO::FETCH_COLUMN, 0 );
	$used_star_names = array_fill( 0, count( $star_names ), 0 );
	if ($debug > 1) {
		echo '<pre> star names:';
		print_r( $star_names );
		echo '</pre>';
	}
	$threshold = 0.01;
	$safe_counter = 0;
	$stars = array ();
	$sum_prob = array_sum( $star_types['prob'] );
	while ( $star_count < $num_stars && $safe_counter < 1000000 ) {
		$safe_counter ++;
		$x = mt_rand( $star_margin, $xmax );
		$y = mt_rand( $star_margin, $ymax );
		$rgb = imagecolorat( $probability_map, $x, $y );
		$type_k = array_rand( $star_types['type'] );
		$type = $star_types['type'][$type_k];
		$prob = $star_types['prob'][$type_k] * (mt_rand( 0, 100 ) / 100);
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
}
function store_user_input($dbh, $debug, $data) {
	/*
	 * stores user input in the database
	 *
	 * $dbh: object: PDO database handler
	 *
	 * $debug: int debugging level
	 *
	 * $data: array of the form:
	 * [table_name => [ 
	 * 		id1 => [column_name1 => value1, column_name2 => value2 ...], 
	 * 		id2 => [column_name1 => value3, column_name2 => value4 ...]
	 * 		],
	 * table_name2 => [...]
	 * ]
	 */
	$storable = get_db_data_by_columns( $dbh, $debug, 'user_writable_columns' );
	$sql = '';
	$result = [];
	foreach ( $storable as $table => $columns ) {
		if (array_key_exists($table, $data) && is_array($data[$table])) {
			reset( $data[$table] );
			$first_key = key( $data[$table] );
			$col_names = array_flip( array_values($columns) );
			$existing_cols = array_intersect_key( $col_names, $data[$table][$first_key] );
			$set = [];
			foreach ( array_keys( $existing_cols ) as $column ) {
				$set[] = $column . '=:' . $column;
			}
			$set = implode(',', $set);
			$sth = $dbh->prepare( 'UPDATE ' . $table . ' SET ' . $set . ' WHERE id LIKE :id' );
			foreach ( $data[$table] as $id => $row ) {
				$valid_row = array_intersect_key( $row, $col_names );
				$valid_row['id'] = $id;
				$result[] = $sth->execute( $valid_row );
			}
		}
	}
	return $result;
}

/*
 * actual code below
 */
$debug = false;
$db = "mooo";
$table = "stars";
$user = "mooo";
$pw = "mooo";
/*
 * for debugging purposes: disable later:
 */
if ($_GET) {
	if (isset( $_GET["debug"] )) {
		echo '<pre> GET:';
		print_r( $_GET );
		echo '</pre>';
		$debug = $_GET["debug"];
	}
	if (isset( $_GET["db"] )) {
		$db = $_GET["db"];
	}
	if (isset( $_GET["table"] )) {
		$table = $_GET["table"];
	}
	if (isset( $_GET["uids"] )) {
		if ($_GET["uids"]) {
			$uids = $_GET["uids"];
			// make sure uids is an array
			if (is_string( $uids )) {
				$uids = explode( ',', $uids );
			} elseif (is_numeric( $uids )) {
				$uids[0] = $uids;
			}
		}
	}
}
$dbh = 0;

try {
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
	case 'new_galaxy' :
		$num_stars = 50;
		if (array_key_exists('num_stars', $data) && $data['num_stars']) {
			$num_stars = $data['num_stars'];
		}
		create_galaxy( $dbh, $debug, $num_stars );
	case 'get_stars' :
		$where = where_from_uids( $data );
		$result = get_db_data( $dbh, $debug, 'stars', $where );
		break;
	case 'get_planets' :
		$where = where_from_uids( $data );
		$result = get_db_data( $dbh, $debug, 'planets', $where );
		break;
	case 'store_user_input' :
		$result = array( 'message' => 'Error: could not store user input.');
		try {
			$updates = store_user_input($dbh, $debug, $data);
			$result['data'] = array_sum($updates);
			$result['details'] = $updates;
			$result['message'] = 'Updated ' . $result['data'] . ' rows.' ;
		} catch (Exception $e) {
			$result['message'] = $e->getMessage();
		}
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