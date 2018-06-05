---
layout: debug
title: 'MoOO: Debugging'
navtitle: debug
navorder: 30
uid: debug
---
<div class="row pb-3">
	<div class="col-12">
		<button class="btn btn-default" id="run-All_Tests">Run all tests</button>
	</div>
</div>

<?php
function var_dump_in_card($var, string $title, $var_dump_options = null) {
	echo '<div class="card text-dark"><div class="card-body">
<h5 class="card-title">' . $title . '</h5>
<div class="card-text">';
	var_dump( $var, $var_dump_options );
	echo '</div></div></div>';
}
$actions = array (
		'new_galaxy',
		'get_stars',
		'get_planets',
		'store_user_input',
		'next_turn' 
);
$actionData = array (
		'new_galaxy' => '{ "data": { "num_stars": 10}}',
		'get_stars' => '{ "data": { "uids": [1,2,4]}}',
		'get_planets' => '{ "data": { "uids": [1,2,4]}}',
		'store_user_input' => '{"data":{"planets":{"1":{"id":"1","star_id":"1","name":"Regulus b","environment":"tundra","size":"tiny","special":"none","max_pop":"3","owner_id":null,"industry":"0","population":"0","defense":"0","pollution":"0","focus":"industryResources","shipResources":"0","defenseResources":"0","industryResources":"100","ecoResources":"0","researchResources":"0","stats":"{}"},"2":{"id":"2","star_id":"1","name":"Regulus c","environment":"ocean","size":"huge","special":"none","max_pop":"11","owner_id":null,"industry":"0","population":"0","defense":"0","pollution":"0","focus":"industryResources","shipResources":"0","defenseResources":"0","industryResources":"100","ecoResources":"0","researchResources":"0","stats":"{}"},"3":{"id":"3","star_id":"1","name":"Regulus d","environment":"arid","size":"huge","special":"none","max_pop":"10","owner_id":null,"industry":"0","population":"0","defense":"0","pollution":"0","focus":"industryResources","shipResources":"0","defenseResources":"0","industryResources":"100","ecoResources":"0","researchResources":"0","stats":"{}"},"4":{"id":"4","star_id":"1","name":"Earth","environment":"terran","size":"medium","special":"none","max_pop":"9.6","owner_id":"1","industry":"57.3997","population":"3.18257","defense":"0","pollution":"0","focus":"industryResources","shipResources":"0","defenseResources":"0","industryResources":"40","ecoResources":"60","researchResources":"0","stats":"{\"useable_industry\":27.668499999999998,\"max_industry\":96,\"current_gdp\":55.336999999999996,\"clean_eco_cost\":13.834249999999999,\"bonus\":{\"industry\":1,\"research\":\"1\",\"pop_growth\":\"0.07\"}}"},"5":{"id":"5","star_id":"1","name":"Regulus f","environment":"steppe","size":"tiny","special":"fertile","max_pop":"5","owner_id":null,"industry":"0","population":"0","defense":"0","pollution":"0","focus":"industryResources","shipResources":"0","defenseResources":"0","industryResources":"100","ecoResources":"0","researchResources":"0","stats":"{}"}}}}',
		'next_turn' => '{}' 
		
		
);
foreach ( $actions as $action ) {
	echo '<div class="row pb-3"><div class="col-12">
	<button id="test-' . $action . '" class="btn btn-default test-btn">Test "' . $action . '"</button>
	<input type="text" id="custom-' . $action . '" class="form-control">
	<button id="toggle-' . $action . '" class="btn btn-default d-none">Show/hide results</button><div id="' . $action . '-result-container" class="card d-none"><div id="' . $action . '-result" class="card-body"></div></div>
</div></div>
';
}
?>
<script type="text/javascript">
var testCommand = function(command, data) {
	console.log(command);
	$.post("http://"+ document.domain + "/play.php?action=" + command + "&debug=1", data)
	.done(function(data,textStatus,jqXHR) {
		$("#test-" + command).removeClass("btn-default btn-success btn-danger").addClass("btn-success");
		$("#toggle-" + command).removeClass("d-none");
		$("#" + command + "-result").html("<pre>" + String(data) + "</pre>");
		$("#toggle-" + command).click(function(){
			$("#" + command + "-result-container").toggleClass("d-none");
		});
	})
	.fail( function(jqXHR) {
		$("#test-" + command).removeClass("btn-default btn-success btn-danger").addClass("btn-danger");
		$("#toggle-" + command).removeClass("d-none");
		$("#" + command + "-result").html(jqXHR.responseText);
		$("#toggle-" + command).click(function(){
			$("#" + command + "-result-dontainer").toggleClass("d-none");
		});
	});
}
$(function (){
<?php
echo '
	$("#run-All_Tests").click(function(){
		$(".test-btn").click();
	});
';
foreach ( $actions as $action ) {
	echo '	$("#test-' . $action . '").click(function(){
		if ($("#custom-' . $action . '").val()) {
			var data = { "data": JSON.parse($("#custom-' . $action . '").val()) };
		} else {
			var data = ' . $actionData[$action] . ';
		}
		testCommand("' . $action . '", data);
	});
';
}
?>

});
</script>
<div class="row pb-3">
	<div class="col-12">
		<div class="card bg-secondary">
			<div class="card-body">
				<h3 class="card-title">Database_Connector unit tests:</h3>
				<div class="card-text">
<?php
echo "<p> requiring 'lib/Database_Table.php' and 'lib/Database_Connector.php'...\n";
try {
	require 'lib/Database_Connector.php';
	require 'lib/Database_Table.php';
	echo "o.k.</p>";
} catch ( Exception $e ) {
	echo $e->getMessage() . '</p>';
	return;
}
echo "<p> creating instance of Database_Connector...\n";
try {
	$dbc = new Database_Connector();
	echo "o.k.</p>";
} catch ( Exception $e ) {
	echo $e->getMessage() . '</p>';
	return;
}
echo "<p> creating instance of Database_Table without table name...\n";
try {
	$planets = new Database_Table( $dbc->get_dbh(), '' );
} catch ( Database_TableException $e ) {
	echo 'This error is supposed to happen:<br>' . $e->getMessage() . '</p>';
}
echo "<p> creating instance of Database_Table with wrong type of database handler...\n";
try {
	$planets = new Database_Table( null, 'planets' );
} catch ( TypeError $e ) {
	$expected = 'Argument 1 passed to Database_Table::__construct() must be an instance of PDO';
	$message = $e->getMessage();
	if (substr( $message, 0, strlen( $expected ) ) === $expected) {
		echo 'o.k. This error is supposed to happen:<br>' . $message . '</p>';
	} else {
		echo 'Got an unexpected error message:<br>' . $message . '</p>';
	}
}
echo "<p> creating instance of Database_Table with a table name that does not exist in the database...\n";
try {
	$planets = new Database_Table( $dbc->get_dbh(), 'not_there' );
} catch ( Database_TableException $e ) {
	$expected = 'Cannot find table';
	$message = $e->getMessage();
	if (substr( $message, 0, strlen( $expected ) ) === $expected) {
		echo 'o.k. This error is supposed to happen:<br>' . $message . '</p>';
	} else {
		echo 'Got an unexpected error message:<br>' . $message . '</p>';
	}
}
echo "<p> creating instance of Database_Table `planets`...\n";
try {
	$planets = new Database_Table( $dbc->get_dbh(), 'planets' );
	echo "o.k.</p>";
} catch ( Exception $e ) {
	echo $e->getMessage() . '</p>';
	return;
}
try {
	var_dump_in_card( $planets->get_db_data('LIMIT 2'), 'fetching first two rows of planet data from the database...' );
} catch ( Exception $e ) {
	echo '<p>' . $e->getMessage() . '</p>';
	return;
}
/** @todo unit test every method of Database_Table */
var_dump_in_card( $planets, 'Database_Table object $planets:' );
?>
    </div>
			</div>
		</div>
	</div>