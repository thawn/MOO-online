<?php
/*
 * function declarations:
 */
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
	$black = imagecolorallocate( $probability_map, 0, 0, 0 );
	$xmax = imagesx( $probability_map ) - 2;
	$ymax = imagesy( $probability_map ) - 2;
	$star_count = 0;
	switch ($age) {
		case 'old' :
			$prob_type = 'prob_old';
			break;
		case 'young' :
			$prob_type = 'prob_old';
			break;
		default :
			$prob_type = 'prob';
	}
	if ($debug) {
		echo '<pre> $prob_type:';
		print_r( $prob_type );
		echo '</pre>';
	}
	foreach ( $dbh->query( 'SELECT type,' . $prob_type . ' FROM star_types' ) as $row ) {
		$star_types['type'][] = $row['type'];
		$star_types['prob'][] = $row[$prob_type];
	}
	if ($debug) {
		echo '<pre> star types:';
		print_r( $star_types );
		echo '</pre>';
	}
	$star_names = $dbh->query( 'SELECT name FROM star_names' )->fetchAll( PDO::FETCH_COLUMN, 0 );
	if ($debug > 1) {
		echo '<pre> star names:';
		print_r( $star_names );
		echo '</pre>';
	}
	$threshold = 0.01;
	$safe_counter = 0;
	$stars = array ();
	while ( $star_count < $num_stars && $safe_counter < 1000000 ) {
		$safe_counter ++;
		$x = mt_rand( 2, $xmax );
		$y = mt_rand( 2, $ymax );
		$rgb = imagecolorat( $probability_map, $x, $y );
		$type_k = array_rand( $star_types['type'] );
		$type = $star_types['type'][$type_k];
		$prob = $star_types['prob'][$type_k] * (mt_rand( 0, 100 ) / 100);
		$sum_prob = array_sum( $star_types['prob'] );
		if (weigh_probabilities( $rgb, $type, $prob, $sum_prob ) > $threshold) {
			$name_k = array_rand( $star_names );
			$stars[] = array (
					'x' => $x / ($xmax + 2),
					'y' => $y / ($ymax + 2),
					'name' => $star_names[$name_k],
					'type' => $type 
			);
			imagesetpixel( $probability_map, $x, $y, $black );
			$star_count ++;
		}
	}
	if ($debug) {
		echo '<pre> stars:';
		print_r( $stars );
		echo '</pre>';
	}
	$dbh->exec( 'DROP TABLE IF EXISTS stars; CREATE TABLE IF NOT EXISTS stars
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		type varchar(30) CHARACTER SET utf8 DEFAULT "red",
		name varchar(255) CHARACTER SET utf8,
		x FLOAT NOT NULL,
		y FLOAT NOT NULL,
		PRIMARY KEY (id)
	)' );
	$sql = 'INSERT INTO stars (`' . implode( "`, `", array_keys( $stars[0] ) ) . '`) VALUES ';
	$values = array ();
	foreach ( $stars as $star ) {
		$values[] = "('" . implode( "', '", $star ) . "')";
	}
	$sql .= implode( ", ", $values );
	if ($debug) {
		echo '<pre> sql:';
		print_r( $sql );
		echo '</pre>';
	}
	
	$dbh->exec( $sql );
}

/*
 * actual code below
 */

header( 'content-type: application/json; charset=utf-8' );
header( "Access-Control-Allow-Origin: *" );
$debug = false;
$db = "mooo";
$table = "stars";
$user = "mooo";
$pw = "mooo";
$uids = [ ];
$num_stars = 50;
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

if ($_GET) {
	if (isset( $_GET["galaxy"] )) {
		if (is_numeric( $_GET["galaxy"] )) {
			$num_stars = $_GET["galaxy"];
		}
		create_galaxy( $dbh, $debug, $num_stars );
	}
}

/*
 * calculate running sum from mysql:
 * set @csum := 0;
 * select id, count, (@csum := @csum + count) as cumulative_sum
 * from YourTable
 * order by id;
 */

$where = '';
if (! empty( $uids )) {
	$where = ' WHERE id IN (' . implode( ',', $uids ) . ')';
}

$result = array ();
foreach ( $dbh->query( 'SELECT * FROM ' . $table . $where ) as $row ) { // Fetch the data
	if ($debug) {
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
echo json_encode( $result );
// Close the connection
$dbh = null;
?>