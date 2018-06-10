<?php

/** @todo add i18n */

/**
 * Database related functions:
 */
require 'lib/Database_Connector.php';
require 'lib/Database_Table.php';
require 'lib/Star_Types.php';
require 'lib/Stars.php';
require 'lib/Planets.php';
require 'lib/Players.php';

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
		$where = 'WHERE id IN (' . $uid_str . ')';
	}
	return $where;
}


/**
 * Advance the game by one turn.
 *
 * Update planets according to the game rules.
 *
 * @todo : Ship production and movement.
 * @todo : Perform research and update players accordingly.
 *      
 * @param array $players
 *        	player data.
 * @param Planets $planets
 *        	Planets table handler.
 */
function next_turn(array $players, Planets $planets) {
	$data = [ ];
	foreach ( $players as $player ) {
		$research_output = $planets->next_turn( $player );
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
$dbc = new Database_Connector();
$stars = new Stars( $dbc->get_dbh() );
$planets = new Planets( $dbc->get_dbh() );
$players = new Players( $dbc->get_dbh() );

switch ($action) {
	case 'new_galaxy' :
		/**
		 * create a new galaxy
		 */
		$num_stars = 50;
		$num_players = 2;
		if (array_key_exists( 'num_stars', $data ) && $data['num_stars']) {
			$num_stars = ( int ) $data['num_stars'];
		}
		if (array_key_exists( 'num_players', $data ) && $data['num_players']) {
			$num_players = ( int ) $data['num_players'];
		}
		$star_types = $stars->create_galaxy( $num_stars, $num_players );
		$planets->create_planets( $stars->get_db_data(), $star_types );
		$players->create_players( $num_players );
		$planets->create_homeworlds( $players->get_db_data() );
	case 'get_player_game_data' :
		$result['message'] = 'error, could not fetch player game data';
		if (array_key_exists( 'currentPlayer', $data ) && $data['currentPlayer']) {
			$result['planets'] = $planets->get_known_data_for($data['currentPlayer']);
			$result['players'] = $players->get_known_data_for($data['currentPlayer']);
			$result['stars'] = $stars->get_db_data();
			$result['message'] = 'success';
		}
		break;
	case 'store_user_input' :
		$result = array (
				'message' => 'Error: could not store user input.' 
		);
		try {
			$updates = $dbc->store_user_input( $data );
			$result['data'] = array_sum( $updates );
			$result['details'] = $updates;
			$result['message'] = 'Updated ' . $result['data'] . ' rows.';
		} catch ( Exception $e ) {
			$result['message'] = $e->getMessage();
		}
		break;
	case 'next_turn' :
		$result['message'] = 'error, could not proceed to next turn';
		foreach ( $players->get_db_data() as $player ) {
			$production = $planets->next_turn( $player );
		}
		if (array_key_exists( 'currentPlayer', $data ) && $data['currentPlayer']) {
			$result['planets'] = $planets->get_known_data_for($data['currentPlayer']);
			$result['players'] = $players->get_known_data_for($data['currentPlayer']);
			$result['stars'] = $stars->get_db_data();
			$result['message'] = 'success';
		}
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
?>