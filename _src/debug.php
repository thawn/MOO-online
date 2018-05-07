--- 
layout: debug 
title: 'MoOO: Debugging' 
navtitle: debug 
navorder: 03 
uid: debug 
---
<button class="btn btn-default" id="run-All_Tests">Run all tests</button>

<?php
$actions = array('new_galaxy', 'get_stars', 'get_planets', 'store_user_input');
$actionData = array(
		'new_galaxy' => '{ "data": { "num_stars": 10}}',
		'get_stars' => '{ "data": { "uids": [1,2,4]}}',
		'get_planets' => '{ "data": { "uids": [1,2,4]}}',
		'store_user_input' => '{"data":{"planets":{"1":{"id":"1","environment":"ocean","size":"medium","special":"none","max_pop":"88","industry":"0","population":"0","pop_growth":"0","research":"0","defense":"0","focus":"industryResources","shipResources":"29","defenseResources":"0","industryResources":"71","ecoResources":"0","researchResources":"0"},"3":{"id":"3","environment":"ocean","size":"medium","special":"none","max_pop":"88","industry":"0","population":"0","pop_growth":"0","research":"0","defense":"0","focus":"shipResources","shipResources":"79","defenseResources":"0","industryResources":"20","ecoResources":"1","researchResources":"0"}}}}'
);
foreach ($actions as $action) {
	echo '<div class="row"><div class="col-12">
	<button id="test-' . $action . '" class="btn btn-default">Test "' . $action . '"</button>
	<input type="text" id="custom-' . $action .'" class="form-control">
	<button id="toggle-' . $action . '" class="btn btn-default d-none">Show results</button><div id="' . $action . '-result-container" class="card d-none"><div id="' . $action . '-result" class="card-body"></div></div>
</div></div>
';
}
echo '<script type="text/javascript">$(function (){
	$("#run-All_Tests").click(function(){
		$("#run-All_Tests").toggleClass("btn-success");
	});
';
foreach ($actions as $action) {
	echo '$("#test-' . $action . '").click(function(){
	if ($("#custom-' . $action . '").val()) {
		var data = { "data": JSON.parse($("#custom-' . $action . '").val()) };
	} else {
		var data = ' . $actionData[$action] . ';
	}
	$.post("http://"+ document.domain + "/play.php?action=' . $action . '", data)
	.done(function(data,textStatus,jqXHR) {
		$("#test-' . $action . '").removeClass("btn-default").addClass("btn-success");
		$("#toggle-' . $action . '").removeClass("d-none");
		$("#' . $action . '-result").html("<pre>" + String(data) + "</pre>");
		$("#toggle-' . $action . '").click(function(){
			$("#' . $action . '-result-container").toggleClass("d-none");
		});
	})
	.fail( function(jqXHR) {
		$("#test-' . $action . '").removeClass("btn-default").addClass("btn-danger");
		$("#toggle-' . $action . '").removeClass("d-none");
		$("#' . $action . '-result").html(jqXHR.responseText);
		$("#toggle-' . $action . '").click(function(){
			$("#' . $action . '-result-dontainer").toggleClass("d-none");
		});
	});
});';
}
echo '});</script>';
?>